import { request } from './index'

/** 与 PC 端 /api/batches 聊天核验数据结构一致 */
export interface ChatMessage {
  id: number
  role: 'user' | 'assistant' | 'system'
  kind: 'text' | 'image' | 'result'
  content: string
  image_url?: string
  payload?: any
  created_at?: string
}

export interface Batch {
  id: number
  code: string
  /** 生产任务单号（POST /batches/auto 创建的批次携带） */
  order_no?: string
  group_id: number
  group_name: string
  /** ready 待核验 / passed 通过(解锁) / locked 异常锁定 / rechecking 整改复检中 / closed 已关闭 */
  status: string
  /** pass 一致通过 / inconsistent 信息不一致 / recognition_failed 识别失败 */
  conclusion: string | null
  last_round: number
  fail_reason: string
  target_lot: string
  target_gtin?: string
  messages: ChatMessage[]
  created_at?: string
}

/** 批次列表项（列表接口不返回 messages） */
export interface BatchBrief {
  id: number
  code: string
  group_id: number
  group_name?: string
  status: string
  conclusion: string | null
  last_round: number
  target_lot: string
  target_gtin?: string
  created_at?: string
}

/** 批次列表（与 PC 端 /api/batches 一致，支持 status / pageNum / pageSize） */
export async function fetchBatches(params?: {
  status?: string
  pageNum?: number
  pageSize?: number
}): Promise<{ total: number; items: BatchBrief[] }> {
  const res: any = await request.get('/batches', { params })
  return { total: res.total ?? 0, items: res.items ?? [] }
}

/** 创建数据核对批次（与 PC 同一接口） */
export async function createBatch(payload: {
  group_id: number
  target_lot: string
  target_gtin?: string
}): Promise<Batch> {
  const res: any = await request.post('/batches', payload)
  return res
}

/** POST /batches/auto 失败时 detail 对象结构（detail 也可能是纯字符串） */
export interface AutoBatchErrorDetail {
  code?: 'group_not_found' | 'group_ambiguous' | 'group_not_ready'
  message?: string
  /** group_not_found */
  brand?: string
  series?: string
  suggested_group_name?: string
  /** group_ambiguous */
  candidates?: { id: number; name: string }[]
  /** group_not_ready */
  group_id?: number
}

/**
 * 主入口：按任务单号一键创建批次（自动匹配核对组 + 金蝶取基线）。
 * 幂等：同任务单号存在未关闭批次时直接返回该批次（重复扫码 = 恢复现场）。
 * 成功返回体与 GET /batches/{id} 详情完全一致（含 messages/baseline/rows）。
 */
export async function createBatchAuto(orderNo: string): Promise<Batch> {
  const res: any = await request.post('/batches/auto', { order_no: orderNo })
  return res
}

export async function getBatch(id: number | string): Promise<Batch> {
  const res: any = await request.get(`/batches/${id}`)
  return res
}

/** 上传照片进行一轮 AI 核验（与 PC chatUpload 一致） */
export async function chatUpload(id: number | string, files: File[]): Promise<Batch> {
  const fd = new FormData()
  files.forEach((f) => fd.append('files', f))
  const res: any = await request.post(`/batches/${id}/chat-upload`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return res
}

/** 文字询问核验助手 */
export async function chatText(id: number | string, content: string): Promise<Batch> {
  const res: any = await request.post(`/batches/${id}/chat-text`, { content })
  return res
}

/** 录入异常整改，进入复检。reasonId 为选中异常原因的 id；选「其他」时 note 为手动填写的具体原因 */
export async function rework(id: number | string, reasonId: number, action: string, note?: string): Promise<Batch> {
  const body: Record<string, any> = { reason_id: reasonId, action }
  if (note) body.note = note
  const res: any = await request.post(`/batches/${id}/rework`, body)
  return res
}

/** 关闭归档 */
export async function closeBatch(id: number | string): Promise<Batch> {
  const res: any = await request.post(`/batches/${id}/close`)
  return res
}

/** 人工核验放行：批次 locked/rechecking 时人工确认实物无问题直接通过（返回完整批次详情）。reasonId 为选中放行理由的 id */
export async function manualRelease(id: number | string, reasonId: number, note?: string): Promise<Batch> {
  const body: Record<string, any> = { reason_id: reasonId }
  if (note) body.note = note
  const res: any = await request.post(`/batches/${id}/manual-release`, body)
  return res
}

/** 校验配置里的原因/理由选项（与 PC 端校验配置同源） */
export interface ReasonOption {
  id: number
  code: string
  label: string
  /** 选中后是否需手动填写说明；接口缺省时由前端按文案兜底 */
  requires_note?: boolean
  is_active: boolean
  sort_order: number
}

/** 人工放行：放行理由选项（GET /api/release-reasons） */
export async function getReleaseReasons(): Promise<ReasonOption[]> {
  const res: any = await request.get('/release-reasons')
  return res?.items ?? []
}

/** 录入整改：异常原因选项（GET /api/rework-reasons） */
export async function getReworkReasons(): Promise<ReasonOption[]> {
  const res: any = await request.get('/rework-reasons')
  return res?.items ?? []
}
