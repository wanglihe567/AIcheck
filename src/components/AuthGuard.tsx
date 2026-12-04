import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { getKeycloak, initKeycloak } from '@/utils/keycloak'
import { isWework } from '@/utils/device'
import { useUserStore } from '@/store/useUserStore'

interface Props {
  children: React.ReactNode
}

export default function AuthGuard({ children }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const { isLoggedIn, setKeycloakToken, logout } = useUserStore()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const kc = getKeycloak()

    // 单例 + 共享 init Promise，避免 StrictMode 双挂载导致 code 被消费两次
    initKeycloak('check-sso').then((authenticated) => {
      if (authenticated) {
        // 登录成功，保存 token
        setKeycloakToken(kc.token!)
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

  if (error || !isLoggedIn) {
    return <Navigate to="/login" replace />
  }

  return <>{children}</>
}
