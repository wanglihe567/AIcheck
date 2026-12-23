import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Alert, Button, Card, Empty, Form, Image, Input, Modal, Popconfirm, Radio, Space, Spin, Tag,
  Typography, message,
} from 'antd'
import {
  ArrowLeftOutlined, CheckCircleOutlined, CloseCircleOutlined, CameraOutlined,
  DownOutlined, FileDoneOutlined, LockOutlined, RightOutlined, RobotOutlined,
  SafetyCertificateOutlined, SendOutlined, ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { chatText, chatUpload, closeBatch, errMsg, getBatch, getReleaseReasons, getReworkReasons, manualRelease, rework } from '../api'
import { useAuth } from '../auth'
import { conclusionTag, statusTag } from '../App'

const { Text, Paragraph } = Typography

const CARRIER_COLOR: Record<string, string> = {
  seal_sticker: 'geekblue',
  aluminum_foil: 'cyan',
  box: 'green',
  task_order: 'gold',
  vendor_code: 'purple',
}

/** 是否需手动填写说明：优先用接口的 requires_note，缺失时按文案兑底（含「其他」或「说明」） */
function needManualNote(opt: { label: string; requires_note?: boolean }): boolean {
  return opt.requires_note ?? /其他|说明/.test(opt.label)
}

export default function Chat() {
  const { batchId } = useParams()
  const nav = useNavigate()
  const { can } = useAuth()
  const id = Number(batchId)

  const [batch, setBatch] = useState<any>(null)
  const [notFound, setNotFound] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [text, setText] = useState('')
  const [reworkOpen, setReworkOpen] = useState(false)
  const [reworkSaving, setReworkSaving] = useState(false)
  const [lockExpanded, setLockExpanded] = useState(false)
  const [reworkForm] = Form.useForm()
  // 异常原因单选：选项来自后端校验配置（仅 is_active=true）；选「其他」时需手动填写原因
  const [reasonOptions, setReasonOptions] = useState<{ id: number; code: string; label: string; requires_note?: boolean }[]>([])
  const [reasonId, setReasonId] = useState<number | ''>('')
  const [otherReason, setOtherReason] = useState('')
  const [otherReasonError, setOtherReasonError] = useState(false)
  // 人工放行弹窗：理由单选 + 补充说明（仅 requires_note 选项显示）；选项来自后端校验配置（仅 is_active=true）
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [releaseId, setReleaseId] = useState<number | ''>('')
  const [releaseNote, setReleaseNote] = useState('')
  const [releaseSaving, setReleaseSaving] = useState(false)
  const [releaseOptions, setReleaseOptions] = useState<{ id: number; code: string; label: string; requires_note?: boolean }[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const load = async (silent = false) => {
    try {
      const d = await getBatch(id)
      setBatch(d)
      setNotFound(false)
    } catch (e) {
      if (!silent) {
        setNotFound(true)
        message.error(errMsg(e))
      }
    }
  }

  useEffect(() => { load() }, [id])

  // 新消息自动滚动到底部
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [batch?.messages?.length, processing])

  const pickImages = () => fileRef.current?.click()

  const doUpload = async (files: File[]) => {
    if (!files.length) return
    setProcessing(true)
    try {
      const d = await chatUpload(id, files)
      setBatch(d)
      if (d.conclusion === 'pass') message.success('本轮核验全部一致，批次已解锁')
      else if (d.conclusion === 'inconsistent') message.warning('发现不一致项，批次已锁定，请录入整改')
      else message.error('未能识别物料信息，请重新拍照上传')
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setProcessing(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const sendText = async () => {
    const content = text.trim()
    if (!content) return
    setText('')
    setProcessing(true)
    try {
      await chatText(id, content)
      await load(true)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setProcessing(false)
    }
  }

  /** 打开录入整改弹窗：拉取启用中的异常原因选项 */
  const openRework = async () => {
    setReasonId('')
    setOtherReason('')
    setOtherReasonError(false)
    setReworkOpen(true)
    try {
      const data = await getReworkReasons()
      const opts = (data?.items ?? [])
        .filter((it: any) => it.is_active)
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((it: any) => ({ id: it.id, code: it.code, label: it.label, requires_note: it.requires_note }))
      setReasonOptions(opts)
    } catch (e) {
      message.error(errMsg(e))
    }
  }

  const chosenReason = reasonOptions.find((r) => r.id === reasonId)

  const submitRework = async () => {
    if (!reasonId) {
      message.warning('请选择异常原因')
      return
    }
    // 先标记「其他」未填的红框，再校验整改措施，保证 1、2 能同时变红
    const other = otherReason.trim()
    const needNote = !!chosenReason && needManualNote(chosenReason)
    setOtherReasonError(needNote && !other)
    let v: { action: string }
    try {
      v = await reworkForm.validateFields()
    } catch {
      return
    }
    if (needNote && !other) {
      message.warning('选择「其他」时请填写异常原因')
      return
    }
    // 传选中项 id；「其他」时附带手动填写的具体原因作为 note
    setReworkSaving(true)
    try {
      const d = await rework(
        id,
        chosenReason!.id,
        v.action,
        needManualNote(chosenReason!) ? other : undefined,
      )
      setBatch(d)
      setReworkOpen(false)
      reworkForm.resetFields()
      message.success('整改措施已记录，请上传照片复检')
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setReworkSaving(false)
    }
  }

  const doClose = async () => {
    try {
      const d = await closeBatch(id)
      setBatch(d)
      message.success('批次已关闭归档')
    } catch (e) {
      message.error(errMsg(e))
    }
  }

  /** 打开人工放行弹窗：拉取启用中的放行理由选项 */
  const openRelease = async () => {
    setReleaseId('')
    setReleaseNote('')
    setReleaseOpen(true)
    try {
      const data = await getReleaseReasons()
      const opts = (data?.items ?? [])
        .filter((it: any) => it.is_active)
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((it: any) => ({ id: it.id, code: it.code, label: it.label, requires_note: it.requires_note }))
      setReleaseOptions(opts)
    } catch (e) {
      message.error(errMsg(e))
    }
  }

  /** 人工核验放行：locked/rechecking 时人工确认实物无问题，直接通过本批次（无需重传） */
  const submitRelease = async () => {
    const chosen = releaseOptions.find((r) => r.id === releaseId)
    if (!chosen) {
      message.warning('请选择放行理由')
      return
    }
    const note = releaseNote.trim()
    if (needManualNote(chosen) && !note) {
      message.warning('选择「其他」时请填写说明')
      return
    }
    setReleaseSaving(true)
    try {
      const d = await manualRelease(id, chosen.id, needManualNote(chosen) ? note : undefined)
      setBatch(d)
      setReleaseOpen(false)
      setReleaseId('')
      setReleaseNote('')
      message.success('已人工放行，本批次核验通过')
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setReleaseSaving(false)
    }
  }

  /** 二次确认后再提交放行，强调审计责任 */
  const confirmRelease = () => {
    const chosen = releaseOptions.find((r) => r.id === releaseId)
    if (!chosen) {
      message.warning('请选择放行理由')
      return
    }
    if (needManualNote(chosen) && !releaseNote.trim()) {
      message.warning('选择「其他」时请填写说明')
      return
    }
    Modal.confirm({
      title: '确认人工放行？',
      content: '人工放行后本批次视为核验通过，放行记录将计入审计日志。确认放行？',
      okText: '确认放行',
      cancelText: '取消',
      onOk: submitRelease
    })
  }

  if (notFound) {
    return <Card><Empty description="批次不存在或无权访问">
      <Button type="primary" onClick={() => nav('/workbench')}>返回工作台</Button>
    </Empty></Card>
  }
  if (!batch) {
    return <Card style={{ textAlign: 'center', padding: 48 }}><Spin tip="加载核验会话…" /></Card>
  }

  const status = batch.status
  const canVerify = can('batch:verify')
  const canRework = can('batch:rework')
  const uploadDisabled = processing || status === 'locked' || status === 'closed' || !canVerify

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 112px)' }}>
      {/* 头部：批次指针 */}
      <Card size="small" styles={{ body: { padding: '10px 16px' } }} style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Space wrap>
            <Button type="text" size="small" icon={<ArrowLeftOutlined />} onClick={() => nav('/records')}>
              核验记录
            </Button>
            <Text strong style={{ fontSize: 15 }}>{batch.code}</Text>
            <Tag color="blue">{batch.group_name}</Tag>
            <Tag color={statusTag(status).color}>{statusTag(status).text}</Tag>
            {batch.conclusion && <Tag color={conclusionTag(batch.conclusion).color}>{conclusionTag(batch.conclusion).text}</Tag>}
          </Space>
          <Space wrap>
            <Text type="secondary" style={{ fontSize: 13 }}>
              当前指针：批号 <Text strong style={{ color: '#cf1322' }}>{batch.target_lot}</Text>
              {batch.target_gtin && <> / GTIN <Text strong style={{ color: '#cf1322' }}>{batch.target_gtin}</Text></>}
              {' '}· 已核验 {batch.last_round} 轮
            </Text>
            {status === 'locked' && canRework && (
              <Button danger type="primary" size="small" icon={<ToolOutlined />} onClick={openRework}>
                录入整改
              </Button>
            )}
            {(status === 'locked' || status === 'rechecking') && canVerify && (
              <Button
                size="small"
                icon={<SafetyCertificateOutlined />}
                onClick={openRelease}
              >
                人工放行
              </Button>
            )}
            {status === 'passed' && canVerify && (
              <Popconfirm title="确认本批次核验通过并关闭归档？" onConfirm={doClose}>
                <Button type="primary" size="small" icon={<FileDoneOutlined />}>关闭归档</Button>
              </Popconfirm>
            )}
            <Button size="small" onClick={() => nav('/workbench')}>新建批次</Button>
          </Space>
        </div>
      </Card>

      {/* 锁定提示条：默认收起，避免大段失败原因挤占会话区域 */}
      {status === 'locked' && (
        <Alert
          type="error" showIcon icon={<LockOutlined />} style={{ marginBottom: 12 }}
          message="批次已异常锁定"
          action={
            <Button type="link" size="small" onClick={() => setLockExpanded((prev) => !prev)}>
              {lockExpanded ? '收起详情' : '展开详情'}
            </Button>
          }
          description={
            lockExpanded ? (
              <Space direction="vertical" size={2}>
                <Text type="danger" style={{ fontSize: 13 }}>{batch.fail_reason}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  请核对现场物料：实物无问题可{canVerify ? '点「人工放行」直接通过本批次' : '由检验员人工放行'}；
                  确属异常则{canRework ? '点击「录入整改」填写原因与整改措施，再上传照片复检' : '通知质量主管/检验员录入整改'}。
                </Text>
              </Space>
            ) : undefined
          }
        />
      )}

      {/* 消息流 */}
      <Card
        styles={{ body: { padding: 0, flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' } }}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}
      >
        <div ref={bodyRef} style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', background: '#f5f7fa' }}>
          {(batch.messages || []).map((m: any) => <MessageBubble key={m.id} m={m} />)}
          {processing && (
            <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
              <Avatar role="assistant" />
              <div style={{
                background: '#fff', border: '1px solid #e8e8e8', borderRadius: 10,
                padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10,
              }}>
                <Spin size="small" />
                <Text type="secondary">正在识别照片并按核对组逐行比对，请稍候…</Text>
              </div>
            </div>
          )}
        </div>

        {/* 输入栏 */}
        <div style={{ borderTop: '1px solid #f0f0f0', padding: '12px 16px', background: '#fff' }}>
          {status === 'closed' ? (
            <Alert type="info" showIcon message="本批次已关闭归档，可在核验记录中查看历史" />
          ) : (
            <Space.Compact style={{ width: '100%' }}>
              <input
                ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  if (files.length) doUpload(files)
                }}
              />
              <Button
                size="large"
                type={uploadDisabled ? 'default' : 'primary'}
                ghost={!uploadDisabled}
                icon={<CameraOutlined />}
                disabled={uploadDisabled}
                onClick={pickImages}
                style={{ marginRight: 8 }}
              >
                上传三合一照片
              </Button>
              <Input
                size="large"
                placeholder={
                  status === 'locked'
                    ? '批次已锁定，请先录入整改措施…'
                    : '也可以输入文字询问核验助手，回车发送…'
                }
                value={text}
                disabled={processing}
                onChange={(e) => setText(e.target.value)}
                onPressEnter={sendText}
              />
              <Button size="large" type="primary" icon={<SendOutlined />} disabled={processing || !text.trim()}
                onClick={sendText} style={{ marginLeft: 8 }}>
                发送
              </Button>
            </Space.Compact>
          )}
          <div style={{ marginTop: 6, fontSize: 12, color: '#999' }}>
            请拍摄【封口贴 + 铝箔 + 包装盒】同框照片上传（可多选）；AI 将自动识别二维码/条码并按核对组逐行比对，
            封口贴/铝箔批号须与任务单批号列一致，铝箔 GIN 码须在厂商代码 GTIN 列中。
          </div>
        </div>
      </Card>

      {/* 整改录入 */}
      <Modal
        title="录入异常整改措施"
        open={reworkOpen}
        onOk={submitRework}
        confirmLoading={reworkSaving}
        onCancel={() => setReworkOpen(false)}
        okText="提交并进入复检"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={reworkForm} layout="vertical" style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 8, fontSize: 13 }}>
              <Text type="danger">* </Text>异常原因（单选）
            </div>
            {reasonOptions.length === 0 ? (
              <Text type="secondary">暂无可选异常原因，请先在校验配置中添加</Text>
            ) : (
              <Radio.Group value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
                <Space direction="vertical" size={8}>
                  {reasonOptions.map((r) => (
                    <Radio key={r.id} value={r.id}>{r.label}</Radio>
                  ))}
                </Space>
              </Radio.Group>
            )}
            {chosenReason && needManualNote(chosenReason) && (
              <Input.TextArea
                rows={2}
                status={otherReasonError ? 'error' : undefined}
                style={{ marginTop: 10, marginBottom: 18 }}
                value={otherReason}
                onChange={(e) => {
                  setOtherReason(e.target.value)
                  if (e.target.value.trim()) setOtherReasonError(false)
                }}
                placeholder="请填写具体异常原因（必填）"
                maxLength={200}
                showCount
              />
            )}
          </div>
          <Form.Item name="action" label="整改措施" rules={[{ required: true, message: '请填写整改措施' }]}>
            <Input.TextArea rows={3} placeholder="例如：已更换正确版本包装盒，重新拍照待复检" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 人工核验放行 */}
      <Modal
        title="人工核验放行"
        open={releaseOpen}
        onOk={confirmRelease}
        confirmLoading={releaseSaving}
        onCancel={() => setReleaseOpen(false)}
        okText="通过此次核验"
        cancelText="取消"
        okButtonProps={{ disabled: !releaseId }}
        destroyOnClose
      >
        <div style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 8, fontSize: 13, color: '#555' }}>放行理由（单选）</div>
          {releaseOptions.length === 0 ? (
            <Text type="secondary">暂无可选放行理由，请先在校验配置中添加</Text>
          ) : (
            <Radio.Group value={releaseId} onChange={(e) => setReleaseId(e.target.value)}>
              <Space direction="vertical" size={8}>
                {releaseOptions.map((r) => (
                  <Radio key={r.id} value={r.id}>{r.label}</Radio>
                ))}
              </Space>
            </Radio.Group>
          )}
          {(() => {
            const chosen = releaseOptions.find((r) => r.id === releaseId)
            return chosen && needManualNote(chosen) ? (
              <div style={{ marginTop: 12, marginBottom: 18 }}>
                <div style={{ marginBottom: 6, fontSize: 13, color: '#555' }}>
                  <Text type="danger">* </Text>补充说明（必填）
                </div>
                <Input.TextArea
                  rows={3}
                  maxLength={200}
                  showCount
                  value={releaseNote}
                  onChange={(e) => setReleaseNote(e.target.value)}
                  placeholder="请说明人工核验放行的具体理由"
                />
              </div>
            ) : null
          })()}
        </div>
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------- 消息渲染

function Avatar({ role }: { role: string }) {
  const style: React.CSSProperties = {
    width: 36, height: 36, borderRadius: '50%', flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 18, color: '#fff',
  }
  if (role === 'assistant') {
    return <div style={{ ...style, background: 'linear-gradient(135deg,#1677ff,#722ed1)' }}><RobotOutlined /></div>
  }
  return <div style={{ ...style, background: '#52c41a' }}><UserOutlined /></div>
}

function MessageBubble({ m }: { m: any }) {
  const time = m.created_at?.replace('T', ' ').slice(11, 19)

  if (m.role === 'system') {
    return (
      <div style={{ textAlign: 'center', margin: '14px 0' }}>
        <Tag style={{ whiteSpace: 'pre-wrap', padding: '4px 12px', fontSize: 12, color: '#666', background: '#eee', border: 'none' }}>
          {m.content}
        </Tag>
        <div style={{ fontSize: 11, color: '#bbb', marginTop: 2 }}>{time}</div>
      </div>
    )
  }

  const isUser = m.role === 'user'

  let body: React.ReactNode
  if (m.kind === 'image') {
    body = (
      <Image
        src={m.image_url || m.content}
        width={260}
        style={{ borderRadius: 10, border: '1px solid #e8e8e8', display: 'block' }}
      />
    )
  } else if (m.kind === 'result') {
    body = <ResultCard payload={m.payload} content={m.content} />
  } else {
    body = (
      <div style={{
        maxWidth: 560,
        background: isUser ? '#1677ff' : '#fff',
        color: isUser ? '#fff' : 'inherit',
        border: isUser ? 'none' : '1px solid #e8e8e8',
        borderRadius: 10, padding: '10px 14px',
        whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.7,
      }}>
        {m.content}
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexDirection: isUser ? 'row-reverse' : 'row' }}>
      <Avatar role={m.role} />
      <div style={{ maxWidth: '82%' }}>
        {body}
        <div style={{ fontSize: 11, color: '#bbb', marginTop: 4, textAlign: isUser ? 'right' : 'left' }}>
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
  // 一致组在上默认整组收起，需关注组在下默认展开且逐行展开；全部通过时一致组也收起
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
      ? { color: '#f6ffed', border: '#b7eb8f', icon: <CheckCircleOutlined style={{ color: '#52c41a' }} />, title: `第 ${payload?.round} 轮核验：全部一致，批次已解锁 ✅` }
      : conclusion === 'inconsistent'
        ? { color: '#fff2f0', border: '#ffccc7', icon: <CloseCircleOutlined style={{ color: '#ff4d4f' }} />, title: `第 ${payload?.round} 轮核验：发现 ${failCount} 行不一致，批次已锁定 🔒` }
        : { color: '#fffbe6', border: '#ffe58f', icon: <CloseCircleOutlined style={{ color: '#faad14' }} />, title: `第 ${payload?.round} 轮核验：未能完成识别 ⚠️` }

  return (
    <div style={{
      maxWidth: 720, background: head.color, border: `1px solid ${head.border}`,
      borderRadius: 12, padding: '14px 16px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        {head.icon}
        <Text strong>{head.title}</Text>
      </div>

      <Space wrap size={4} style={{ marginBottom: 8 }}>
        <Tag color="success">一致 {passCount} 行</Tag>
        {failCount > 0 && <Tag color="error">不一致 {failCount} 行</Tag>}
        {naCount > 0 && <Tag>未比对 {naCount} 行</Tag>}
        {payload?.recognized?.length > 0 && (
          <Tag color="blue">识别到：{payload.recognized.map((c: string) =>
            ({ seal_sticker: '封口贴', aluminum_foil: '铝箔', box: '包装盒' } as any)[c] || c).join('、')}</Tag>
        )}
        {payload?.qr_count > 0 && <Tag color="purple">二维码/条码 {payload.qr_count} 个</Tag>}
      </Space>

      {/* 不一致信息合集：暂时隐藏，改由下方分组逐行展示不一致详情
      {conclusion !== 'pass' && payload?.fail_msgs?.length > 0 && (
        <Alert
          type="error" showIcon style={{ marginBottom: 10, padding: '6px 10px' }}
          message={<Paragraph style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 13 }}>{(payload.fail_msgs || []).join('\n')}</Paragraph>}
        />
      )}
      */}

      {rows.length > 0 && (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
            <Button type="link" size="small" style={{ fontSize: 12, padding: 0 }} onClick={toggleAll}>
              {allExpanded ? '全部收起' : '全部展开'}
            </Button>
          </div>
          <Space direction="vertical" size={8} style={{ width: '100%' }}>
            {passRows.length > 0 && (
              <div
                onClick={() => setPassGroupOpen((o) => !o)}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', userSelect: 'none' }}
              >
                <Text type="success" style={{ fontSize: 12 }}>
                  {passGroupOpen ? '▼' : '▶'} ✅ 一致（{passRows.length} 行）{!passGroupOpen && ' · 点击展开'}
                </Text>
                <Button
                  type="link" size="small" style={{ fontSize: 12, padding: 0 }}
                  onClick={(e) => { e.stopPropagation(); setPassGroupOpen((o) => !o) }}
                >
                  {passGroupOpen ? '收起本组' : '展开本组'}
                </Button>
              </div>
            )}
            {passGroupOpen && passRows.map((r) => (
              <RowResult key={r.row_no} row={r} expanded={expanded.has(r.row_no)} onToggle={() => toggleRow(r.row_no)} />
            ))}
            {otherRows.length > 0 && (
              <div
                onClick={() => setOtherGroupOpen((o) => !o)}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: passRows.length > 0 ? 4 : 0, cursor: 'pointer', userSelect: 'none' }}
              >
                <Text type="danger" style={{ fontSize: 12 }}>
                  {otherGroupOpen ? '▼' : '▶'} ⚠️ 需关注（{otherRows.length} 行）{!otherGroupOpen && ' · 点击展开'}
                </Text>
                <Button
                  type="link" size="small" style={{ fontSize: 12, padding: 0 }}
                  onClick={(e) => { e.stopPropagation(); setOtherGroupOpen((o) => !o) }}
                >
                  {otherGroupOpen ? '收起本组' : '展开本组'}
                </Button>
              </div>
            )}
            {otherGroupOpen && otherRows.map((r) => (
              <RowResult key={r.row_no} row={r} expanded={expanded.has(r.row_no)} onToggle={() => toggleRow(r.row_no)} />
            ))}
          </Space>
        </>
      )}

      {conclusion === 'pass' && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          所有比对行均已通过，可点击右上角「关闭归档」结束本批次；如需再次确认也可继续上传照片。
        </Text>
      )}
      {conclusion === 'inconsistent' && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          请核对现场物料，点击右上角「录入整改」后重新上传照片复检。
        </Text>
      )}
      {conclusion === 'recognition_failed' && (
        <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{content}</Text>
      )}
    </div>
  )
}

function RowResult({ row, expanded, onToggle }: { row: any; expanded: boolean; onToggle: () => void }) {
  const pass = row.result === 'pass'
  const na = row.result === 'na'
  const values: any[] = row.values || []
  return (
    <div style={{
      background: '#fff', borderRadius: 8, border: '1px solid #eee',
      borderLeft: `4px solid ${pass ? '#52c41a' : na ? '#d9d9d9' : '#ff4d4f'}`,
      padding: '8px 12px',
    }}>
      <div
        onClick={onToggle}
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          marginBottom: expanded ? 6 : 0, cursor: 'pointer', userSelect: 'none',
        }}
      >
        <Space size={6}>
          {expanded ? <DownOutlined style={{ fontSize: 10, color: '#999' }} /> : <RightOutlined style={{ fontSize: 10, color: '#999' }} />}
          <Text strong style={{ fontSize: 13 }}>第 {row.row_no} 行</Text>
          <Tag color={pass ? 'success' : na ? 'default' : 'error'} style={{ marginInlineEnd: 0 }}>
            {pass ? '一致' : na ? '未比对' : '不一致'}
          </Tag>
        </Space>
        {!pass && !na && <Text type="danger" style={{ fontSize: 12 }}>{row.remark}</Text>}
      </div>
      {expanded && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {values.map((v, i) => {
          const missing = !v.value
          return (
            <div key={i} style={{
              fontSize: 12, background: v.side === 'baseline' ? '#f0f5ff' : '#fafafa',
              border: '1px solid #f0f0f0', borderRadius: 6, padding: '3px 8px',
              opacity: missing ? 0.7 : 1,
            }}>
              <Tag color={CARRIER_COLOR[v.carrier] || 'default'} style={{ marginInlineEnd: 4, fontSize: 11 }}>
                {v.carrier_name}
              </Tag>
              <Text type="secondary">{v.label}：</Text>
              {missing ? (
                <Text type="danger">未识别</Text>
              ) : (
                <Text strong style={{ color: v.side === 'baseline' ? '#1d39c4' : undefined }}>
                  {v.value}
                </Text>
              )}
              {v.is_list && <Tag color="orange" style={{ marginInlineStart: 4, fontSize: 10 }}>列</Tag>}
            </div>
          )
        })}
      </div>}
    </div>
  )
}
