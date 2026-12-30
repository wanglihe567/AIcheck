import { request } from './index'

/** 数据核对组（与 PC 端 /api/groups 返回结构一致） */
export interface CoreGroup {
  id: number
  name: string
  remark?: string
  row_count: number
  batch_count: number
}

/** 核验指针可选项（与 PC 端 /api/groups/{id}/target-options 一致） */
export interface TargetOptions {
  lots: string[]
  gtins: string[]
}

/**
 * 核对组列表排序：首条保持不动（默认核对组置顶），其余按 id 倒序，
 * 新建 / 复制出的组自然排在前面（与 PC 端一致）。
 */
export function sortGroupsKeepFirst<T extends { id: number }>(items: T[]): T[] {
  if (items.length <= 2) return items
  return [items[0], ...items.slice(1).sort((a, b) => b.id - a.id)]
}

/** 获取数据核对组列表（首条保持，其余倒序） */
export async function fetchGroups(): Promise<CoreGroup[]> {
  const res: any = await request.get('/groups')
  return sortGroupsKeepFirst(res.items || [])
}

/** 获取某核对组的核验指针可选项（生产批号 / GTIN） */
export async function fetchTargetOptions(groupId: number): Promise<TargetOptions> {
  const res: any = await request.get(`/groups/${groupId}/target-options`)
  return { lots: res.lots || [], gtins: res.gtins || [] }
}

/** 从金蝶按任务单号拉取基线，返回本次可选的批号 / GTIN */
export async function fetchBaselineFromKingdee(groupId: number, taskId: string): Promise<TargetOptions> {
  const res: any = await request.post(`/groups/${groupId}/baseline-from-kingdee`, { order_no: taskId })
  return { lots: res.lots || [], gtins: res.gtins || [] }
}

/**
 * 金蝶包装图状态（与 PC 端 /api/kingdee/images 一致）。
 * ready=三张齐 / partial=部分 / failed=失败 / disabled=直连模式不取图。
 */
export interface KingdeeImagesResult {
  order_no: string
  status: 'ready' | 'partial' | 'failed' | 'disabled'
  images?: Record<string, { carrier: string; url: string; size: number }>
  got?: number
  expected?: number
  error?: string | null
}

/**
 * 同步拉取金蝶包装图（POST /api/kingdee/images?order_no=...，权限 baseline:manage）。
 * 后端取完才回，耗时较长，前端不设超时（timeout: 0）。
 */
export async function fetchKingdeeImages(orderNo: string): Promise<KingdeeImagesResult> {
  return request.post('/kingdee/images', undefined, {
    params: { order_no: orderNo },
    timeout: 0
  })
}

/** 上传基线照片并 AI 识别（与 PC 端同一接口）：task_order 任务单 / vendor_code 厂商代码 */
export async function uploadBaseline(groupId: number, carrier: 'task_order' | 'vendor_code', file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res: any = await request.post(`/groups/${groupId}/baseline/${carrier}`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return res
}

/** 获取核对组详情（含基线与任务单 × 厂商代码交叉校验结果） */
export async function getGroupBaseline(groupId: number) {
  const res: any = await request.get(`/groups/${groupId}`)
  return res
}

// ---------------- 核对组管理（移动端整合 PC 端「数据核对组」功能） ----------------

/** 载体常量（与 PC 端一致） */
export const CARRIERS = [
  { code: 'seal_sticker', name: '封口贴' },
  { code: 'aluminum_foil', name: '铝箔' },
  { code: 'box', name: '包装盒' },
  { code: 'task_order', name: '生产任务单' },
  { code: 'vendor_code', name: '厂商代码' }
]

/** 物料字段库字段 */
export interface MatField {
  id: number
  carrier_type: string
  field_label: string
  match_type: string
  is_list: boolean
  source: string
}

/** 获取物料字段库（按载体分组） */
export async function fetchMaterialFields(): Promise<Record<string, MatField[]>> {
  const res: any = await request.get('/material-fields')
  return res.fields || {}
}

/** 核对组详情（含 rows：cells 里每个载体带 field_id） */
export interface GroupRowCell {
  field_id?: number
  field_label?: string
}
export interface GroupDetail {
  id: number
  name: string
  remark?: string
  rows?: { cells: Record<string, GroupRowCell> }[]
}

export async function fetchGroupDetail(groupId: number): Promise<GroupDetail> {
  return request.get(`/groups/${groupId}`)
}

export async function createGroup(d: { name: string; remark?: string }): Promise<CoreGroup> {
  return request.post('/groups', d)
}

export async function updateGroup(groupId: number, d: { name?: string; remark?: string }) {
  return request.put(`/groups/${groupId}`, d)
}

export async function deleteGroupApi(groupId: number) {
  return request.delete(`/groups/${groupId}`)
}

/**
 * 保存比对关系行：payload 为 [{ 载体code: field_id, ... }, ...]。
 * 带 kingdeeOrderNo 时后端会同步自动生成物料外观提示（取完才回，较慢，不设超时），
 * 返回组对象含 hints_status / hints_error / appearance_hints；不带则与以前完全一致。
 */
export async function saveGroupRowsApi(
  groupId: number,
  rows: Record<string, number>[],
  kingdeeOrderNo?: string
) {
  return request.put(
    `/groups/${groupId}/rows`,
    kingdeeOrderNo ? { rows, kingdee_order_no: kingdeeOrderNo } : { rows },
    kingdeeOrderNo ? { timeout: 0 } : undefined
  )
}

/** 物料外观提示：可配置载体 + 当前描述 */
export interface AppearanceHintsData {
  carriers: { code: string; name: string }[]
  appearance_hints: Record<string, string>
}

export async function fetchAppearanceHints(groupId: number): Promise<AppearanceHintsData> {
  const res: any = await request.get(`/groups/${groupId}/appearance-hints`)
  return { carriers: res?.carriers || [], appearance_hints: res?.appearance_hints || {} }
}

/** 上传物料照片 → AI 生成外观描述（不入库，仅返回文本） */
export async function generateAppearanceHint(groupId: number, carrier: string, file: File): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  const res: any = await request.post(`/groups/${groupId}/appearance-hints/${carrier}`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000
  })
  if (typeof res === 'string') return res.trim()
  return String(
    res?.appearance_hint ?? res?.hint ?? res?.description ?? res?.text ??
    res?.appearance_hints?.[carrier] ?? res?.data ?? ''
  ).trim()
}

/** 保存外观提示（JSON 一次性提交） */
export async function saveAppearanceHintsApi(groupId: number, hints: Record<string, string>) {
  return request.put(`/groups/${groupId}/appearance-hints`, { appearance_hints: hints })
}

/** 当前用户是否有配置管理权限（与 PC 端 config:manage 对齐；后端不可达时降级读 Keycloak 角色） */
export async function checkCanManage(): Promise<boolean> {
  try {
    const me: any = await request.get('/auth/me')
    const perms: string[] = Array.isArray(me?.permissions) ? me.permissions : []
    return perms.includes('*') || perms.includes('config:manage')
  } catch {
    const kc = (window as any).__keycloak
    const roles: string[] = [
      ...(kc?.tokenParsed?.realm_access?.roles || []),
      ...((kc?.tokenParsed?.resource_access?.ebmedical_verification?.roles) || [])
    ]
    return roles.some((r) => ['admin', 'manager'].includes(r))
  }
}

const GROUP_KEY = 'new_agent_group'

/** 记录当前选择的数据核对组，供后续页面使用 */
export function setSelectedGroup(group: { id: number; name: string }) {
  localStorage.setItem(GROUP_KEY, JSON.stringify(group))
}

export function getSelectedGroup(): { id: number; name: string } | null {
  try {
    const raw = localStorage.getItem(GROUP_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
