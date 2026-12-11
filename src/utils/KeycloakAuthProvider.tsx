import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import type { ReactNode } from 'react'
import Keycloak from 'keycloak-js'

interface KeycloakAuthContext {
  keycloak: Keycloak | null
  authenticated: boolean
  loading: boolean
  token: string | null
  refreshToken: () => Promise<void>
  login: () => Promise<void>
  logout: () => Promise<void>
}

const KeycloakAuthContext = createContext<KeycloakAuthContext>({
  keycloak: null,
  authenticated: false,
  loading: true,
  token: null,
  refreshToken: async () => {},
  login: async () => {},
  logout: async () => {},
})

export function useKeycloakAuth() {
  return useContext(KeycloakAuthContext)
}

interface KeycloakAuthProviderProps {
  children: ReactNode
  onLoad?: 'login-required' | 'check-sso'
}

export function KeycloakAuthProvider({ children, onLoad = 'login-required' }: KeycloakAuthProviderProps) {
  const [keycloak, setKeycloak] = useState<Keycloak | null>(null)
  const [authenticated, setAuthenticated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [token, setToken] = useState<string | null>(null)

  const refreshToken = useCallback(async () => {
    if (keycloak?.authenticated) {
      const updated = await keycloak.updateToken(5000)
      if (updated) {
        setToken(keycloak.token ?? null)
      }
    }
  }, [keycloak])

  const login = useCallback(async () => {
    await keycloak?.login()
  }, [keycloak])

  const logout = useCallback(async () => {
    await keycloak?.logout({ redirectUri: window.location.origin })
  }, [keycloak])

  useEffect(() => {
    import('@/utils/keycloak').then(({ getKeycloak, initKeycloak }) => {
      const kc = getKeycloak()
      setKeycloak(kc)

      // 单例 + 共享 init Promise，避免多实例争抢 authorization code
      initKeycloak(onLoad).then((authenticated) => {
        setAuthenticated(authenticated)
        setToken(authenticated ? (kc.token ?? null) : null)
        setLoading(false)
      }).catch((error) => {
        console.error('Keycloak initialization failed:', error)
        setLoading(false)
      })
    })
  }, [onLoad])

  const value = {
    keycloak,
    authenticated,
    loading,
    token,
    refreshToken,
    login,
    logout,
  }

  return (
    <KeycloakAuthContext.Provider value={value}>
      {children}
    </KeycloakAuthContext.Provider>
  )
}
