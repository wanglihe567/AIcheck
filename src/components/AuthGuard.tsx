import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { getKeycloak, initKeycloak, hasSystemAccess, REQUIRED_CLIENT_ROLE } from '@/utils/keycloak'
import { isWework } from '@/utils/device'
import { useUserStore } from '@/store/useUserStore'
import NoPermission from '@/components/NoPermission'

interface Props {
  children: React.ReactNode
}

export default function AuthGuard({ children }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const { isLoggedIn, setKeycloakToken } = useUserStore()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // 权限校验：已登录但缺少 dv-system-access 角色时为 true
  const [noPermission, setNoPermission] = useState(false)

  useEffect(() => {
    const kc = getKeycloak()

    // 单例 + 共享 init Promise，避免 StrictMode 双挂载导致 code 被消费两次
    initKeycloak('check-sso').then((authenticated) => {
      if (authenticated) {
        // 登录成功，保存 token
        setKeycloakToken(kc.token!)
        // TODO: 权限校验开发前的调试日志——打印 token 中的角色内容
        console.log('[AuthGuard] 已登录，用户:', kc.tokenParsed?.preferred_username)
        console.log('[AuthGuard] realm 角色 (realm_access.roles):', kc.tokenParsed?.realm_access?.roles)
        console.log('[AuthGuard] 客户端角色 (resource_access):', kc.tokenParsed?.resource_access)
        console.log('[AuthGuard] tokenParsed 完整内容:', kc.tokenParsed)
        // 登录校验通过后再校验一层权限：resource_access.ebmedical_verification.roles 需含 dv-system-access
        if (!hasSystemAccess(kc)) {
          console.warn(`[AuthGuard] 缺少客户端角色 ${REQUIRED_CLIENT_ROLE}，跳转无权限页面`)
          setNoPermission(true)
        }
        setError(null)
        setLoading(false)
      } else {
        // 未登录：跳转 Keycloak；企微客户端内直接走企微静默授权，外部浏览器显示 SSO 登录页
        kc.login({
          redirectUri: window.location.href,
          ...(isWework() ? { idpHint: 'wecom' } : {}),
        })
      }
    }).catch((err) => {
      console.error('Keycloak init failed:', err)
      setError('认证服务初始化失败')
      setLoading(false)
    })
  }, [])

  if (loading) {
    return <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>加载中...</div>
  }

  // 已登录但无 dv-system-access 角色：显示无权限页面（移动端不显示「退出登录」按钮）
  if (noPermission) {
    return (
      <NoPermission
        username={getKeycloak().tokenParsed?.name || getKeycloak().tokenParsed?.kd_username}
      />
    )
  }

  if (error || !isLoggedIn) {
    return <Navigate to="/login" replace />
  }

  return <>{children}</>
}
