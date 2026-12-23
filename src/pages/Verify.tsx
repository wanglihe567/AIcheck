import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ActionSheet, Button, Dialog, ErrorBlock, Input, Modal, NavBar, Radio,
  SafeArea, SpinLoading, Tag, TextArea, Toast
} from 'antd-mobile'
import type { Action } from 'antd-mobile/es/components/action-sheet'
import { chatText, chatUpload, closeBatch, getBatch, getReleaseReasons, getReworkReasons, manualRelease, rework } from '@/api/batches'
import type { Batch, ChatMessage, ReasonOption } from '@/api/batches'
import { validateFile } from '@/utils/image'
import { isCanceled, pickFile, warmupWeworkSDK } from '@/utils/wework'
import type { PickSource } from '@/utils/wework'
import { statusMeta } from '@/utils/batchStatus'
import './verify.css'

/** 是否需手动填写说明：优先用接口的 requires_note，缺失时按文案兜底（含「其他」或「说明」） */
function needManualNote(opt?: ReasonOption): boolean {
  if (!opt) return false
  return opt.requires_note ?? /其他|说明/.test(opt.label)
}

const CONCLUSION_META: Record<string, { color: 'success' | 'warning' | 'danger'; text: string }> = {
  pass: { color: 'success', text: '一致通过' },
  inconsistent: { color: 'danger', text: '信息不一致' },
  recognition_failed: { color: 'warning', text: '识别失败' }
}

const ACTIONS: Action[] = [
  { text: '拍照', key: 'camera' },
  { text: '从相册选择', key: 'album' }
]

const fmtTime = (v?: string) => v?.replace('T', ' ').slice(11, 19) || ''

export default function Verify() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [batch, setBatch] = useState<Batch | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [text, setText] = useState('')
  const [sheetVisible, setSheetVisible] = useState(false)
  const [reworkOpen, setReworkOpen] = useState(false)
  const [lockExpanded, setLockExpanded] = useState(false)
  // 异常原因单选：选项来自后端校验配置（仅 is_active=true）；选「其他」时需手动填写 reason
  const [reasonOptions, setReasonOptions] = useState<ReasonOption[]>([])
  const [reasonId, setReasonId] = useState('')
  const [reason, setReason] = useState('')
  const [action, setAction] = useState('')
  const [reworkSaving, setReworkSaving] = useState(false)
  // 人工放行弹窗：理由单选 + 补充说明（仅 requires_note 选项显示）；选项来自后端校验配置
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [releaseOptions, setReleaseOptions] = useState<ReasonOption[]>([])
  const [releaseId, setReleaseId] = useState('')
  const [releaseNote, setReleaseNote] = useState('')
  const [releaseSaving, setReleaseSaving] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  const load = async (silent = false) => {
    try {
      setBatch(await getBatch(id))
      setNotFound(false)
    } catch (e: any) {
      if (!silent) {
        setNotFound(true)
        Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '批次加载失败' })
      }
    }
  }

  useEffect(() => {
    warmupWeworkSDK()
    load()
  }, [id])

  // 新消息自动滚动到底部
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [batch?.messages?.length, processing])

  /** 上传照片进行一轮 AI 核验 */
  const handleUpload = async (source: PickSource) => {
    if (!batch) return
    try {
      const file = await pickFile(source, 'image/*')
      validateFile(file, false)
      setProcessing(true)
      // 服务端已做压缩，前端直接上传原图
      const d = await chatUpload(batch.id, [file])
      setBatch(d)
      if (d.conclusion === 'pass') Toast.show({ icon: 'success', content: '本轮核验全部一致，批次已解锁' })
      else if (d.conclusion === 'inconsistent') Toast.show({ icon: 'fail', content: '发现不一致项，批次已锁定，请录入整改' })
      else Toast.show({ icon: 'fail', content: '未能识别物料信息，请重新拍照上传' })
    } catch (e: any) {
      if (!isCanceled(e)) {
        Toast.show({ icon: 'fail', content: e?.response?.data?.detail || e?.message || '上传失败' })
      }
    } finally {
      setProcessing(false)
    }
  }

  const sendText = async () => {
    const content = text.trim()
    if (!content || !batch) return
    setText('')
    setProcessing(true)
    try {
      await chatText(batch.id, content)
      await load(true)
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '发送失败' })
    } finally {
      setProcessing(false)
    }
  }

  const chosenReason = reasonOptions.find((r) => String(r.id) === reasonId)

  /** 打开录入整改弹窗：拉取启用中的异常原因选项 */
  const openRework = async () => {
    setReasonId('')
    setReason('')
    setReworkOpen(true)
    try {
      const items = await getReworkReasons()
      setReasonOptions(
        items
          .filter((it) => it.is_active)
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      )
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '异常原因加载失败' })
    }
  }

  const submitRework = async () => {
    if (!batch) return
    if (!chosenReason) {
      Toast.show({ icon: 'fail', content: '请选择异常原因' })
      return
    }
    // 传选中项 id；「其他」时附带手动填写的具体原因作为 note
    const otherText = reason.trim()
    if (needManualNote(chosenReason) && !otherText) {
      Toast.show({ icon: 'fail', content: '请填写具体异常原因' })
      return
    }
    if (!action.trim()) {
      Toast.show({ icon: 'fail', content: '请填写整改措施' })
      return
    }
    setReworkSaving(true)
    try {
      setBatch(await rework(batch.id, chosenReason.id, action.trim(), needManualNote(chosenReason) ? otherText : undefined))
      setReworkOpen(false)
      setReasonId('')
      setReason('')
      setAction('')
      Toast.show({ icon: 'success', content: '整改措施已记录，请上传照片复检' })
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '提交失败' })
    } finally {
      setReworkSaving(false)
    }
  }

  const doClose = async () => {
    if (!batch) return
    const ok = await Dialog.confirm({ content: '确认本批次核验通过并关闭归档？' })
    if (!ok) return
    try {
      setBatch(await closeBatch(batch.id))
      Toast.show({ icon: 'success', content: '批次已关闭归档' })
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '操作失败' })
    }
  }

  /** 打开人工放行弹窗：拉取启用中的放行理由选项 */
  const openRelease = async () => {
    setReleaseId('')
    setReleaseNote('')
    setReleaseOpen(true)
    try {
      const items = await getReleaseReasons()
      setReleaseOptions(
        items
          .filter((it) => it.is_active)
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      )
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '放行理由加载失败' })
    }
  }

  /** 人工核验放行：locked/rechecking 时人工确认实物无问题，直接通过本批次（无需重传） */
  const submitRelease = async () => {
    if (!batch) return
    const chosen = releaseOptions.find((r) => String(r.id) === releaseId)
    if (!chosen) {
      Toast.show({ icon: 'fail', content: '请选择放行理由' })
      return
    }
    const note = releaseNote.trim()
    if (needManualNote(chosen) && !note) {
      Toast.show({ icon: 'fail', content: '选择「其他」时请填写说明' })
      return
    }
    const ok = await Dialog.confirm({
      content: '人工放行后本批次视为核验通过，放行记录将计入审计日志。确认放行？'
    })
    if (!ok) return
    setReleaseSaving(true)
    try {
      const d = await manualRelease(batch.id, chosen.id, needManualNote(chosen) ? note : undefined)
      setBatch(d)
      setReleaseOpen(false)
      setReleaseId('')
      setReleaseNote('')
      Toast.show({ icon: 'success', content: '已人工放行，本批次核验通过' })
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '放行失败' })
    } finally {
      setReleaseSaving(false)
    }
  }

  const status = batch?.status || 'ready'
  const batchStatus = statusMeta(status)
  const conclusionMeta = batch?.conclusion ? CONCLUSION_META[batch.conclusion] : null
  const uploadDisabled = processing || status === 'locked' || status === 'closed'

  return (
    <div className="chat-page">
      <NavBar onBack={() => navigate('/')}>AI 核验</NavBar>

      {notFound ? (
        <div className="chat-page__loading">
          <ErrorBlock status="empty" title="批次不存在或无权访问" />
          <Button color="primary" onClick={() => navigate('/detect')}>返回检测页</Button>
        </div>
      ) : !batch ? (
        <div className="chat-page__loading">
          <SpinLoading color="primary" />
        </div>
      ) : (
        <>
          {/* 头部：批次指针（移动端无核验记录入口） */}
          <div className="chat-head">
            <div className="chat-head__tags">
              <span className="chat-head__code">{batch.code}</span>
              {batch.group_name && <Tag color="primary">{batch.group_name}</Tag>}
              <Tag color={batchStatus.color}>{batchStatus.text}</Tag>
              {conclusionMeta && <Tag color={conclusionMeta.color}>{conclusionMeta.text}</Tag>}
            </div>
            <div className="chat-head__pointer">
              当前指针：批号 <b>{batch.target_lot}</b>
              {batch.target_gtin && <> / GTIN <b>{batch.target_gtin}</b></>}
              　· 已核验 {batch.last_round} 轮
            </div>
            {(status === 'locked' || status === 'rechecking' || status === 'passed') && (
              <div className="chat-head__actions">
                {(status === 'locked' || status === 'rechecking') && (
                  <Button color="warning" size="small" onClick={openRelease}>
                    人工放行
                  </Button>
                )}
                {status === 'locked' && (
                  <Button color="danger" size="small" onClick={openRework}>录入整改</Button>
                )}
                {status === 'passed' && (
                  <Button color="primary" size="small" onClick={doClose}>关闭归档</Button>
                )}
              </div>
            )}
          </div>

          {/* 锁定提示条：默认收起，避免大段失败原因挤占会话区域 */}
          {status === 'locked' && (
            <div className="chat-lock">
              <button
                type="button"
                className="chat-lock__header"
                aria-expanded={lockExpanded}
                onClick={() => setLockExpanded((prev) => !prev)}
              >
                <span className="chat-lock__title">批次已异常锁定</span>
                <span className="chat-lock__toggle">{lockExpanded ? '收起详情' : '展开详情'}</span>
              </button>
              {lockExpanded && (
                <>
                  <div className="chat-lock__reason">{batch.fail_reason}</div>
                  <div className="chat-lock__tip">
                    请核对现场物料：实物无问题可点「人工放行」直接通过本批次；确属异常则点「录入整改」填写原因与整改措施，再上传照片复检。
                  </div>
                </>
              )}
            </div>
          )}

          {/* 消息流 */}
          <div className="chat-body" ref={bodyRef}>
            {(batch.messages || []).map((m) => (
              <Bubble key={m.id} m={m} />
            ))}
            {processing && (
              <div className="bubble bubble--assistant">
                <span className="bubble__avatar bubble__avatar--ai">AI</span>
                <div className="bubble__text bubble__text--processing">
                  <SpinLoading color="primary" />
                  <span>正在识别照片并按核对组逐行比对，请稍候…</span>
                </div>
              </div>
            )}
          </div>

          {/* 输入栏 */}
          <div className="chat-input">
            {status === 'closed' ? (
              <div className="chat-input__closed">本批次已关闭归档，仅可查看历史会话</div>
            ) : (
              <>
                <div className="chat-input__row">
                  <Button
                    color="primary"
                    fill={uploadDisabled ? 'none' : 'outline'}
                    disabled={uploadDisabled}
                    onClick={() => setSheetVisible(true)}
                  >
                    上传三合一照片
                  </Button>
                  <Input
                    placeholder={status === 'locked' ? '批次已锁定，请先录入整改措施…' : '也可以输入文字询问核验助手…'}
                    value={text}
                    onChange={setText}
                    onEnterPress={sendText}
                    disabled={processing}
                  />
                  <Button color="primary" disabled={processing || !text.trim()} onClick={sendText}>
                    发送
                  </Button>
                </div>
                <div className="chat-input__tip">
                  请拍摄【封口贴 + 铝箔 + 包装盒】同框照片上传；AI 将自动识别二维码/条码并按核对组逐行比对，
                  封口贴/铝箔批号须与任务单批号列一致，铝箔 GIN 码须在厂商代码 GTIN 列中。
                </div>
              </>
            )}
            <SafeArea position="bottom" />
          </div>
        </>
      )}

      <ActionSheet
        visible={sheetVisible}
        actions={ACTIONS}
        onClose={() => setSheetVisible(false)}
        onAction={(a) => {
          setSheetVisible(false)
          handleUpload(a.key as PickSource)
        }}
      />

      {/* 整改录入 */}
      <Modal
        visible={reworkOpen}
        title="录入异常整改措施"
        content={
          <div className="rework-form">
            <div className="rework-form__label">异常原因（单选）</div>
            {reasonOptions.length === 0 ? (
              <div className="rework-form__empty">暂无可选异常原因，请先在校验配置中添加</div>
            ) : (
              <Radio.Group value={reasonId} onChange={(v) => setReasonId(String(v))}>
                <div className="reason-options">
                  {reasonOptions.map((r) => (
                    <Radio key={r.id} value={String(r.id)} className="reason-options__item">
                      {r.label}
                    </Radio>
                  ))}
                </div>
              </Radio.Group>
            )}
            {needManualNote(chosenReason) && (
              <TextArea
                rows={2}
                maxLength={200}
                value={reason}
                onChange={setReason}
                placeholder="请填写具体异常原因（必填）"
              />
            )}
            <div className="rework-form__label">整改措施</div>
            <TextArea
              rows={3}
              value={action}
              onChange={setAction}
              placeholder="例如：已更换正确版本包装盒，重新拍照待复检"
            />
          </div>
        }
        actions={[
          { key: 'cancel', text: '取消', disabled: reworkSaving },
          { key: 'ok', text: reworkSaving ? '提交中…' : '提交并进入复检', primary: true, disabled: reworkSaving }
        ]}
        onAction={(a) => {
          if (a.key === 'ok') submitRework()
          else setReworkOpen(false)
        }}
        onClose={() => setReworkOpen(false)}
      />

      {/* 人工核验放行 */}
      <Modal
        visible={releaseOpen}
        title="人工核验放行"
        content={
          <div className="release-form">
            <div className="release-form__label">放行理由（单选）</div>
            {releaseOptions.length === 0 ? (
              <div className="rework-form__empty">暂无可选放行理由，请先在校验配置中添加</div>
            ) : (
              <Radio.Group
                value={releaseId}
                onChange={(v) => setReleaseId(String(v))}
              >
                <div className="reason-options">
                  {releaseOptions.map((r) => (
                    <Radio key={r.id} value={String(r.id)} className="reason-options__item">
                      {r.label}
                    </Radio>
                  ))}
                </div>
              </Radio.Group>
            )}
            {needManualNote(releaseOptions.find((r) => String(r.id) === releaseId)) && (
              <>
                <div className="release-form__label">补充说明（必填）</div>
                <TextArea
                  rows={3}
                  maxLength={200}
                  value={releaseNote}
                  onChange={setReleaseNote}
                  placeholder="请说明人工核验放行的具体理由"
                />
              </>
            )}
          </div>
        }
        actions={[
          { key: 'cancel', text: '取消', disabled: releaseSaving },
          {
            key: 'ok',
            text: releaseSaving ? '提交中…' : '通过此次核验',
            primary: true,
            disabled: releaseSaving || !releaseId
          }
        ]}
        onAction={(a) => {
          if (a.key === 'ok') submitRelease()
          else setReleaseOpen(false)
        }}
        onClose={() => setReleaseOpen(false)}
      />
    </div>
  )
}

// ---------------------------------------------------------------- 消息渲染

function Bubble({ m }: { m: ChatMessage }) {
  const time = fmtTime(m.created_at)

  if (m.role === 'system') {
    return (
      <div className="bubble-system">
        <span className="bubble-system__tag">{m.content}</span>
        <div className="bubble-system__time">{time}</div>
      </div>
    )
  }

  const isUser = m.role === 'user'
  return (
    <div className={`bubble ${isUser ? 'bubble--user' : 'bubble--assistant'}`}>
      <span className={`bubble__avatar ${isUser ? 'bubble__avatar--user' : 'bubble__avatar--ai'}`}>
        {isUser ? '我' : 'AI'}
      </span>
      <div className="bubble__main">
        {m.kind === 'image' ? (
          <img className="bubble__image" src={m.image_url || m.content} alt="上传照片" />
        ) : m.kind === 'result' ? (
          <ResultCard payload={m.payload} content={m.content} />
        ) : (
          <div className={`bubble__text ${isUser ? 'bubble__text--user' : ''}`}>{m.content}</div>
        )}
        <div className={`bubble__meta ${isUser ? 'bubble__meta--user' : ''}`}>
          {isUser ? '检验员' : '核验助手'} · {time}
        </div>
      </div>
    </div>
  )
}

function ResultCard({ payload, content }: { payload: any; content: string }) {
  const conclusion = payload?.conclusion
  const rows: any[] = payload?.rows || []
  const passCount = rows.filter((r) => r.result === 'pass').length
  const failCount = rows.filter((r) => r.result === 'fail').length
  const naCount = rows.filter((r) => r.result === 'na').length

  // 两级折叠：组级（整组行列表显隐）+ 行级（单行详情显隐）
  // 一致组在上默认整组收起，需关注组在下默认展开且逐行展开
  const passRows = useMemo(() => rows.filter((r) => r.result === 'pass'), [rows])
  const otherRows = useMemo(() => rows.filter((r) => r.result !== 'pass'), [rows])
  const defaultExpanded = useMemo(() => new Set(otherRows.map((r) => r.row_no)), [otherRows])
  const [expanded, setExpanded] = useState<Set<number>>(defaultExpanded)
  const [passGroupOpen, setPassGroupOpen] = useState(false)
  const [otherGroupOpen, setOtherGroupOpen] = useState(conclusion !== 'pass')

  const toggleRow = (rowNo: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(rowNo)) next.delete(rowNo)
      else next.add(rowNo)
      return next
    })
  }
  const allExpanded =
    rows.length > 0 &&
    (passRows.length === 0 || passGroupOpen) &&
    (otherRows.length === 0 || otherGroupOpen) &&
    rows.every((r) => expanded.has(r.row_no))
  const toggleAll = () => {
    if (allExpanded) {
      setExpanded(new Set())
      setPassGroupOpen(false)
      setOtherGroupOpen(false)
    } else {
      setExpanded(new Set(rows.map((r) => r.row_no)))
      setPassGroupOpen(true)
      setOtherGroupOpen(true)
    }
  }

  const head =
    conclusion === 'pass'
      ? { cls: 'result--pass', title: `第 ${payload?.round} 轮核验：全部一致，批次已解锁` }
      : conclusion === 'inconsistent'
        ? { cls: 'result--fail', title: `第 ${payload?.round} 轮核验：发现 ${failCount} 行不一致，批次已锁定` }
        : { cls: 'result--warn', title: `第 ${payload?.round} 轮核验：未能完成识别` }

  return (
    <div className={`result ${head.cls}`}>
      <div className="result__title">{head.title}</div>

      <div className="result__tags">
        <Tag color="success">一致 {passCount} 行</Tag>
        {failCount > 0 && <Tag color="danger">不一致 {failCount} 行</Tag>}
        {naCount > 0 && <Tag>未比对 {naCount} 行</Tag>}
        {payload?.recognized?.length > 0 && (
          <Tag color="primary">
            识别到：{payload.recognized.map((c: string) =>
              ({ seal_sticker: '封口贴', aluminum_foil: '铝箔', box: '包装盒' } as Record<string, string>)[c] || c
            ).join('、')}
          </Tag>
        )}
        {payload?.qr_count > 0 && <Tag color="primary">二维码/条码 {payload.qr_count} 个</Tag>}
      </div>

      {/* 不一致信息合集：暂时隐藏，改由下方分组逐行展示不一致详情
      {conclusion !== 'pass' && payload?.fail_msgs?.length > 0 && (
        <div className="result__failmsgs">{(payload.fail_msgs || []).join('\n')}</div>
      )}
      */}

      {rows.length > 0 && (
        <div className="result__expand-all" onClick={toggleAll}>
          {allExpanded ? '全部收起' : '全部展开'}
        </div>
      )}

      {passRows.length > 0 && (
        <div className="result__group result__group--pass" onClick={() => setPassGroupOpen((o) => !o)}>
          <span>{passGroupOpen ? '▼' : '▶'} ✅ 一致（{passRows.length} 行）{!passGroupOpen && ' · 点击展开'}</span>
          <span
            className="result__group-toggle"
            onClick={(e) => { e.stopPropagation(); setPassGroupOpen((o) => !o) }}
          >
            {passGroupOpen ? '收起本组' : '展开本组'}
          </span>
        </div>
      )}
      {passGroupOpen && passRows.map((r) => (
        <RowResult key={r.row_no} row={r} expanded={expanded.has(r.row_no)} onToggle={() => toggleRow(r.row_no)} />
      ))}
      {otherRows.length > 0 && (
        <div className="result__group result__group--fail" onClick={() => setOtherGroupOpen((o) => !o)}>
          <span>{otherGroupOpen ? '▼' : '▶'} ⚠️ 需关注（{otherRows.length} 行）{!otherGroupOpen && ' · 点击展开'}</span>
          <span
            className="result__group-toggle"
            onClick={(e) => { e.stopPropagation(); setOtherGroupOpen((o) => !o) }}
          >
            {otherGroupOpen ? '收起本组' : '展开本组'}
          </span>
        </div>
      )}
      {otherGroupOpen && otherRows.map((r) => (
        <RowResult key={r.row_no} row={r} expanded={expanded.has(r.row_no)} onToggle={() => toggleRow(r.row_no)} />
      ))}

      {conclusion === 'pass' && (
        <div className="result__note">所有比对行均已通过，可点击右上角「关闭归档」结束本批次；如需再次确认也可继续上传照片。</div>
      )}
      {conclusion === 'inconsistent' && (
        <div className="result__note">
          请核对现场物料：实物无问题可点右上角「人工放行」直接通过；确属异常则点「录入整改」后重新上传照片复检。
        </div>
      )}
      {conclusion === 'recognition_failed' && <div className="result__note">{content}</div>}
    </div>
  )
}

function RowResult({ row, expanded, onToggle }: { row: any; expanded: boolean; onToggle: () => void }) {
  const pass = row.result === 'pass'
  const na = row.result === 'na'
  const values: any[] = row.values || []
  return (
    <div className={`row-result ${pass ? 'row-result--pass' : na ? 'row-result--na' : 'row-result--fail'}`}>
      <div className="row-result__head" onClick={onToggle}>
        <span className={`row-result__arrow ${expanded ? 'row-result__arrow--open' : ''}`}>▸</span>
        <span className="row-result__no">第 {row.row_no} 行</span>
        <Tag color={pass ? 'success' : na ? 'default' : 'danger'}>
          {pass ? '一致' : na ? '未比对' : '不一致'}
        </Tag>
        {!pass && !na && row.remark && <span className="row-result__remark">{row.remark}</span>}
      </div>
      {expanded && <div className="row-result__values">
        {values.map((v, i) => (
          <div className={`chip ${v.side === 'baseline' ? 'chip--baseline' : ''}`} key={i}>
            <span className="chip__carrier">{v.carrier_name}</span>
            <span className="chip__label">{v.label}：</span>
            {!v.value ? (
              <span className="chip__missing">未识别</span>
            ) : (
              <span className={`chip__value ${v.side === 'baseline' ? 'chip__value--baseline' : ''}`}>{v.value}</span>
            )}
            {v.is_list && <span className="chip__list">列</span>}
          </div>
        ))}
      </div>}
    </div>
  )
}
