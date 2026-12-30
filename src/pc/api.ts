import axios from 'axios'

export const api = axios.create({ baseURL: '/' })

// 获取当前 Keycloak token 的辅助函数
// 注意：拦截器在 React 渲染之外执行，不能调用 useAuth() 等 Hook，
// 统一从 window.__keycloak 全局实例读取（AuthProvider 初始化时挂载）
function getKeycloakToken(): string | null {
  const kc = (window as any).__keycloak
  if (kc?.authenticated && kc.token) {
    return kc.token
  }
  return localStorage.getItem('token')
}

api.interceptors.request.use((cfg) => {
  const token = getKeycloakToken() || localStorage.getItem('token')
  if (token) cfg.headers.Authorization = `Bearer ${token}`
  return cfg
})

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      // 仅在确实没有有效 SSO 会话时才重新登录，避免带 token 仍 401 时形成重定向循环
      const kc = (window as any).__keycloak
      if (kc && !kc.authenticated) {
        kc.login({ redirectUri: window.location.href })
      } else if (!kc) {
        localStorage.clear()
        location.href = '/login'
      }
    }
    return Promise.reject(err)
  },
)

export function errMsg(e: any): string {
  const d = e?.response?.data?.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d)) return d.map((x: any) => x.msg).join('；')
  return e?.message || '请求失败'
}

// ---------------- auth ----------------
export const login = (username: string, password: string) => {
  const form = new URLSearchParams()
  form.append('username', username)
  form.append('password', password)
  return api.post('/api/auth/login', form).then((r) => r.data)
}
export const changePassword = (old_password: string, new_password: string) =>
  api.post('/api/auth/change-password', { old_password, new_password })

// ---------------- 物料字段库 ----------------
export const getMaterialFields = () =>
  api.get('/api/material-fields').then((r) => r.data)
export const addMaterialField = (d: { carrier_type: string; field_label: string; match_type: string; is_list: boolean }) =>
  api.post('/api/material-fields', d).then((r) => r.data)
export const updateMaterialField = (id: number, d: any) =>
  api.put(`/api/material-fields/${id}`, d).then((r) => r.data)
export const deleteMaterialField = (id: number) =>
  api.delete(`/api/material-fields/${id}`).then((r) => r.data)
export const scanMaterialFields = (carrier_type: string, file: File) => {
  const fd = new FormData()
  fd.append('carrier_type', carrier_type)
  fd.append('file', file)
  return api.post('/api/material-fields/scan', fd).then((r) => r.data)
}

// ---------------- 数据核对组 ----------------
/** 首条保持（默认核对组置顶），其余按 id 倒序，新建 / 复制的组自然靠前（与移动端一致） */
export function sortGroupsKeepFirst<T extends { id: number }>(items: T[]): T[] {
  if (items.length <= 2) return items
  return [items[0], ...items.slice(1).sort((a, b) => b.id - a.id)]
}
export const listGroups = () =>
  api.get('/api/groups').then((r) => {
    r.data.items = sortGroupsKeepFirst(r.data.items || [])
    return r.data
  })
export const createGroup = (d: { name: string; remark?: string }) =>
  api.post('/api/groups', d).then((r) => r.data)
export const updateGroup = (id: number, d: { name: string; remark?: string }) =>
  api.put(`/api/groups/${id}`, d).then((r) => r.data)
export const deleteGroup = (id: number) =>
  api.delete(`/api/groups/${id}`).then((r) => r.data)
export const getGroup = (id: number) => api.get(`/api/groups/${id}`).then((r) => r.data)
/**
 * 保存比对关系。带 kingdeeOrderNo 时后端会同步自动生成物料外观提示（取完才回，较慢，不设超时），
 * 返回组对象含 hints_status / hints_error / appearance_hints；不带则与以前完全一致。
 */
export const saveGroupRows = (id: number, rows: any[], kingdeeOrderNo?: string) =>
  api
    .put(
      `/api/groups/${id}/rows`,
      kingdeeOrderNo ? { rows, kingdee_order_no: kingdeeOrderNo } : { rows },
      kingdeeOrderNo ? { timeout: 0 } : undefined,
    )
    .then((r) => r.data)
export const getGroupBaseline = (id: number) =>
  api.get(`/api/groups/${id}/baseline`).then((r) => r.data)
export const uploadBaseline = (groupId: number, carrier: string, file: File) => {
  const fd = new FormData()
  fd.append('file', file)
  return api.post(`/api/groups/${groupId}/baseline/${carrier}`, fd).then((r) => r.data)
}
export const editBaseline = (groupId: number, carrier: string, data: any) =>
  api.put(`/api/groups/${groupId}/baseline/${carrier}`, { data }).then((r) => r.data)
export const getTargetOptions = (groupId: number) =>
  api.get(`/api/groups/${groupId}/target-options`).then((r) => r.data)
/** 从金蝶按任务单号拉取基线（与移动端同一接口）：返回本次可选的批号 / GTIN */
export const fetchBaselineFromKingdee = (groupId: number, orderNo: string) =>
  api.post(`/api/groups/${groupId}/baseline-from-kingdee`, { order_no: orderNo }).then((r) => r.data)
/**
 * 同步拉取金蝶包装图（POST /api/kingdee/images?order_no=...，权限 baseline:manage）。
 * 后端取完才回，耗时较长，前端不设超时（timeout: 0）。
 * 返回 { order_no, status: ready|partial|failed|disabled, images, got, expected, error }。
 */
export const fetchKingdeeImages = (orderNo: string) =>
  api
    .post('/api/kingdee/images', undefined, { params: { order_no: orderNo }, timeout: 0 })
    .then((r) => r.data)

// ---------------- 物料外观提示（AI 识别区分物料用） ----------------
export const getAppearanceHints = (groupId: number) =>
  api.get(`/api/groups/${groupId}/appearance-hints`).then((r) => r.data)
export const uploadAppearanceHint = (groupId: number, carrier: string, file: File) => {
  const fd = new FormData()
  fd.append('file', file)
  // 视觉大模型生成约 5~15s，单独放宽超时
  return api
    .post(`/api/groups/${groupId}/appearance-hints/${carrier}`, fd, { timeout: 120000 })
    .then((r) => r.data)
}
export const saveAppearanceHints = (groupId: number, appearanceHints: Record<string, string>) =>
  api.put(`/api/groups/${groupId}/appearance-hints`, { appearance_hints: appearanceHints }).then((r) => r.data)

// ---------------- 数据核对批次 / 聊天核验 ----------------
export const listBatches = (params: any) =>
  api.get('/api/batches', { params }).then((r) => r.data)
export const createBatch = (d: { group_id: number; target_lot: string; target_gtin?: string }) =>
  api.post('/api/batches', d).then((r) => r.data)
/** 主入口：按任务单号一键创建批次（自动匹配核对组 + 金蝶取基线）；幂等：同单号存在未关闭批次时直接返回该批次 */
export const createBatchAuto = (orderNo: string) =>
  api.post('/api/batches/auto', { order_no: orderNo }).then((r) => r.data)
export const getBatch = (id: number) => api.get(`/api/batches/${id}`).then((r) => r.data)
export const chatUpload = (id: number, files: File[]) => {
  const fd = new FormData()
  files.forEach((f) => fd.append('files', f))
  return api.post(`/api/batches/${id}/chat-upload`, fd).then((r) => r.data)
}
export const chatText = (id: number, content: string) =>
  api.post(`/api/batches/${id}/chat-text`, { content }).then((r) => r.data)
export const rework = (id: number, reasonId: number, action: string, note?: string) =>
  api
    .post(`/api/batches/${id}/rework`, note ? { reason_id: reasonId, action, note } : { reason_id: reasonId, action })
    .then((r) => r.data)
export const closeBatch = (id: number) =>
  api.post(`/api/batches/${id}/close`).then((r) => r.data)
export const manualRelease = (id: number, reasonId: number, note?: string) =>
  api
    .post(`/api/batches/${id}/manual-release`, note ? { reason_id: reasonId, note } : { reason_id: reasonId })
    .then((r) => r.data)

// ---------------- 校验配置（人工放行 = release-reasons） ----------------
/** 获取「人工放行」表格数据（放行理由列表） */
export const getReleaseReasons = () =>
  api.get('/api/release-reasons').then((r) => r.data)
/** 新增放行理由 */
export const addReleaseReason = (d: { label: string; is_active: boolean }) =>
  api.post('/api/release-reasons/create', d).then((r) => r.data)
/** 修改放行理由（可改文案 / 启用状态） */
export const updateReleaseReason = (id: number, d: { label?: string; is_active?: boolean }) =>
  api.put(`/api/release-reasons/${id}/update`, d).then((r) => r.data)
/** 删除放行理由 */
export const deleteReleaseReason = (id: number) =>
  api.delete(`/api/release-reasons/${id}/delete`).then((r) => r.data)

// ---------------- 校验配置（录入整改 = rework-reasons） ----------------
/** 获取「录入整改」表格数据（异常原因列表） */
export const getReworkReasons = () =>
  api.get('/api/rework-reasons').then((r) => r.data)
/** 新增异常原因 */
export const addReworkReason = (d: { label: string; is_active: boolean }) =>
  api.post('/api/rework-reasons/create', d).then((r) => r.data)
/** 修改异常原因（可改文案 / 启用状态） */
export const updateReworkReason = (id: number, d: { label?: string; is_active?: boolean }) =>
  api.put(`/api/rework-reasons/${id}/update`, d).then((r) => r.data)
/** 删除异常原因 */
export const deleteReworkReason = (id: number) =>
  api.delete(`/api/rework-reasons/${id}/delete`).then((r) => r.data)

// ---------------- audit ----------------
export const listAuditLogs = (params: any) => api.get('/api/audit-logs', { params }).then((r) => r.data)
export const getStats = () => api.get('/api/stats').then((r) => r.data)

// ---------------- 常量 ----------------
export const CARRIERS = [
  { code: 'seal_sticker', name: '封口贴' },
  { code: 'aluminum_foil', name: '铝箔' },
  { code: 'box', name: '包装盒背面' },
  { code: 'box_front', name: '包装盒正面' },
  { code: 'task_order', name: '生产任务单' },
  { code: 'vendor_code', name: '厂商代码' },
]
export const CARRIER_NAME: Record<string, string> = Object.fromEntries(
  CARRIERS.map((c) => [c.code, c.name]),
)
export const MATCH_TYPES = [
  { code: 'exact', name: '完全一致' },
  { code: 'contains', name: '包含匹配' },
  { code: 'numeric', name: '数值比对' },
  { code: 'date', name: '日期比对' },
]
