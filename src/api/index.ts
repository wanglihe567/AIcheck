import axios from 'axios'
import { clearToken, getToken } from '@/utils/storage'

export const request = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api'
})

// 获取 Keycloak token 的辅助函数
function getKeycloakToken(): string | null {
  try {
    // 尝试从全局 Keycloak 实例获取 token
    const kc = (window as any).__keycloak
    if (kc?.authenticated && kc.token) {
      return kc.token
    }
  } catch (e) {
    // 降级到 localStorage
  }
  return getToken()
}

request.interceptors.request.use((config) => {
  const token = getKeycloakToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

request.interceptors.response.use(
  (res) => res.data,
  (err) => {
    // 与 PC 端一致：登录态失效时清除 token 并回到登录页
    if (err.response?.status === 401) {
      clearToken()
      if (!location.pathname.endsWith('/login')) location.href = '/login'
    }
    return Promise.reject(err)
  }
)
