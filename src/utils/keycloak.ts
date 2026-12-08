/**
 * Keycloak 配置
 * 用于 PC 端和移动端的 Keycloak 认证集成
 */

import Keycloak from 'keycloak-js'

export const keycloakConfig = {
  url: import.meta.env.VITE_KEYCLOAK_URL || 'http://114.55.32.56',
  realm: import.meta.env.VITE_KEYCLOAK_REALM || 'ebmedical',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'ebmedical_verification',
}

/**
 * 创建 Keycloak 实例
 * @param onLoad - 初始化时的行为
 *   - 'login-required': 未登录则跳转到登录页
 *   - 'check-sso': 检查 SSO 状态，未登录也不跳转
 *   - 'ignore': 不自动跳转
 * @returns Keycloak 实例
 */
export function createKeycloak(onLoad: 'login-required' | 'check-sso' | 'ignore' = 'login-required') {
  return new Keycloak({
    url: keycloakConfig.url,
    realm: keycloakConfig.realm,
    clientId: keycloakConfig.clientId,
  })
}

/**
 * 单例 Keycloak 实例与共享 init Promise。
 * 开发环境 React StrictMode 会双挂载组件，若每次 effect 都新建实例并 init，
 * 会出现两个实例争抢同一个 authorization code：一个换 token 成功、
 * 另一个用已消费的 code 失败后 login-required 再次跳 SSO，形成重定向死循环。
 */
let sharedInstance: Keycloak | null = null
let sharedInit: Promise<boolean> | null = null

export function getKeycloak(): Keycloak {
  if (!sharedInstance) {
    sharedInstance = createKeycloak()
    // 挂载到 window，供 axios 拦截器等 React 外部代码读取 token
    ;(window as any).__keycloak = sharedInstance
  }
  return sharedInstance
}

/** 进入系统所需的客户端角色（resource_access.ebmedical_verification.roles） */
export const REQUIRED_CLIENT_ROLE = 'dv-system-access'

/**
 * 校验当前登录用户是否拥有进入系统的权限：
 * tokenParsed.resource_access.ebmedical_verification.roles 中包含 'dv-system-access'
 */
export function hasSystemAccess(kc: Keycloak | null | undefined): boolean {
  const roles: string[] =
    (kc?.tokenParsed as any)?.resource_access?.ebmedical_verification?.roles || []
  return roles.includes(REQUIRED_CLIENT_ROLE)
}

export function initKeycloak(
  onLoad: 'login-required' | 'check-sso' | 'ignore' = 'login-required',
  idpHint?: string
): Promise<boolean> {
  const kc = getKeycloak()
  if (!sharedInit) {
    sharedInit = kc.init({
      onLoad,
      checkLoginIframe: false,
      flow: 'standard',
      // 企微客户端内直接走企微身份提供商静默授权，跳过 SSO 登录页按钮
      ...(idpHint ? { idpHint } : {}),
    })
  }
  return sharedInit
}
