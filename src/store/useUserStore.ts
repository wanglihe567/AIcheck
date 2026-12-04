import { create } from 'zustand'
import { clearToken, getToken, setToken } from '@/utils/storage'

interface UserInfo {
  userId: string
  userName: string
  avatar: string
}

interface UserState {
  token: string | null
  userInfo: UserInfo | null
  isLoggedIn: boolean
  keycloakToken: string | null
  setKeycloakToken: (token: string) => void
  logout: () => void
}

export const useUserStore = create<UserState>((set, get) => ({
  token: getToken(),
  userInfo: null,
  isLoggedIn: !!getToken(),
  keycloakToken: null,
  setKeycloakToken: (token: string) => {
    setToken(token)
    set({
      token,
      isLoggedIn: true,
      keycloakToken: token
    })
  },
  logout: () => {
    clearToken()
    set({ token: null, userInfo: null, isLoggedIn: false, keycloakToken: null })
    // 退出时调用 Keycloak logout
    const kc = (window as any).__keycloak
    if (kc) {
      kc.logout({ redirectUri: window.location.origin })
    }
  }
}))
