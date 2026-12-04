import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getKeycloak, initKeycloak } from '@/utils/keycloak'
import { isWework } from '@/utils/device'
import { useUserStore } from '@/store/useUserStore'

export default function Login() {
  const navigate = useNavigate()
  const { setKeycloakToken } = useUserStore()

  useEffect(() => {
    const kc = getKeycloak()

    // 单例 + 共享 init Promise，避免 StrictMode 双挂载导致 code 被消费两次
    initKeycloak('login-required', isWework() ? 'wecom' : undefined).then((authenticated) => {
      if (authenticated) {
        // 登录成功，保存 token
        setKeycloakToken(kc.token!)
        navigate('/', { replace: true })
      }
    }).catch((err) => {
      console.error('Keycloak init failed:', err)
    })
  }, [])

  return (
    <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>
      <h2>正在跳转至登录页面...</h2>
      <p>如果页面没有自动跳转，请点击下方按钮手动登录</p>
      <button
        onClick={() => {
          const kc = (window as any).__keycloak
          if (kc) kc.login()
        }}
        style={{
          width: '100%',
          marginTop: 20,
          padding: 12,
          background: '#07c160',
          color: '#fff',
          border: 'none',
          borderRadius: 6,
          fontSize: 15,
          cursor: 'pointer'
        }}
      >
        手动登录
      </button>
    </div>
  )
}
