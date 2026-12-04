import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import type { ReactNode } from 'react'
import Keycloak from 'keycloak-js'
import { getKeycloak, initKeycloak } from '@/utils/keycloak'

export interface AuthUser {
  id: number
  username: string
  real_name: string
  role: string
  role_name: string
  permissions: string[]
}

interface AuthCtx {
  user: AuthUser | null
  setUser: (u: AuthUser | null) => void
  can: (perm: string) => boolean
  keycloak: Keycloak | null
  authenticated: boolean
  loading: boolean
  token: string | null
  refreshToken: () => Promise<void>
  login: () => Promise<void>
  logout: () => Promise<void>
}

const Ctx = createContext<AuthCtx>({
  user: null,
  setUser: () => {},
  can: () => false,
  keycloak: null,
  authenticated: false,
  loading: true,
  token: null,
  refreshToken: async () => {},
  login: async () => {},
  logout: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [keycloak, setKeycloak] = useState<Keycloak | null>(null)
  const [user, setUserState] = useState<AuthUser | null>(() => {
    const raw = localStorage.getItem('user')
    return raw ? JSON.parse(raw) : null
  })
  const [authenticated, setAuthenticated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [token, setToken] = useState<string | null>(null)

  const refreshToken = useCallback(async () => {
    if (keycloak?.authenticated) {
      const updated = await keycloak.updateToken(5000)
      if (updated) {
        setToken(keycloak.token)
        if (keycloak.token) localStorage.setItem('token', keycloak.token)
      }
    }
  }, [keycloak])

  const login = useCallback(async () => {
    await keycloak?.login()
  }, [keycloak])

  const logout = useCallback(async () => {
    await keycloak?.logout({ redirectUri: window.location.origin })
    setUserState(null)
    localStorage.clear()
  }, [keycloak])

  useEffect(() => {
    const kc = getKeycloak()
    setKeycloak(kc)

    // 单例 + 共享 init Promise，避免 StrictMode 双挂载导致 code 被消费两次
    initKeycloak('login-required').then((auth) => {
      setAuthenticated(auth)
      setToken(auth ? kc.token : null)
      if (auth && kc.token) localStorage.setItem('token', kc.token)
      setLoading(false)

      if (auth && kc.token) {
        // 用户身份与权限以后端 /api/auth/me 为准（后端从 Keycloak token 解析角色/权限）
        fetch('/api/auth/me', { headers: { Authorization: `Bearer ${kc.token}` } })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error('me ' + r.status))))
          .then((me: any) => {
            const u: AuthUser = {
              id: me.id ?? 0,
              username: me.username || 'user',
              real_name: me.real_name || me.username || '用户',
              role: me.role || 'inspector',
              role_name: me.role_name || '核验员',
              permissions: Array.isArray(me.permissions) ? me.permissions : [],
            }
            setUserState(u)
            localStorage.setItem('user', JSON.stringify(u))
          })
          .catch(() => {
            // 降级：从 token 解析（realm 角色位于 realm_access.roles）
            const kcUser = kc.tokenParsed
            const realmRoles: string[] = kcUser?.realm_access?.roles || []
            const role = realmRoles.find((r) => ['admin', 'manager', 'inspector'].includes(r)) || 'inspector'
            const u: AuthUser = {
              id: 0,
              username: kcUser?.preferred_username || kcUser?.email || 'user',
              real_name: kcUser?.name || kcUser?.preferred_username || '用户',
              role,
              role_name: role === 'admin' ? '管理员' : role === 'manager' ? '经理' : '核验员',
              permissions: realmRoles,
            }
            setUserState(u)
            localStorage.setItem('user', JSON.stringify(u))
          })
      }
    }).catch((error) => {
      console.error('Keycloak initialization failed:', error)
      setLoading(false)
    })
  }, [])

  const setUser = useCallback((u: AuthUser | null) => {
    setUserState(u)
    if (u) {
      localStorage.setItem('user', JSON.stringify(u))
    } else {
      localStorage.clear()
    }
  }, [])

  const can = useCallback((perm: string) => {
    if (!user) return false
    return user.permissions.includes('*') || user.permissions.includes(perm)
  }, [user])

  const value = useMemo<AuthCtx>(() => ({
    user,
    setUser,
    can,
    keycloak,
    authenticated,
    loading,
    token,
    refreshToken,
    login,
    logout,
  }), [user, setUser, can, keycloak, authenticated, loading, token, refreshToken, login, logout])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
