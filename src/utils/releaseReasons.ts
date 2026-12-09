/**
 * 人工放行理由选项（前端写死，与后端配置保持一致）。
 * requires_note=true 的选项选中时才显示补充说明输入框（由该字段驱动，不判断 code）。
 */
export interface ReleaseReason {
  code: string
  label: string
  requires_note: boolean
}

export const RELEASE_REASONS: ReleaseReason[] = [
  { code: 'blur', label: '印刷模糊/反光，机器无法读清', requires_note: false },
  { code: 'ocr_error', label: '识别错误（形近字/抓错行），人工核对实物一致', requires_note: false },
  { code: 'real_ok', label: '实物核对一致，系统误报', requires_note: false },
  { code: 'other', label: '其他（需填写说明）', requires_note: true }
]

export function releaseReasonOf(code: string): ReleaseReason | undefined {
  return RELEASE_REASONS.find((r) => r.code === code)
}
