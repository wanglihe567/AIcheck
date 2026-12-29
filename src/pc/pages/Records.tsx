import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button, Card, Checkbox, Col, DatePicker, Descriptions, Divider, Drawer, Empty, Image, Input, Popover,
  Row, Select, Space, Statistic, Table, Tag, Timeline, Tooltip, Typography,
} from 'antd'
import dayjs from 'dayjs'
import { FilterOutlined, ReloadOutlined, MessageOutlined } from '@ant-design/icons'
import { getBatch, getStats, listBatches, listGroups } from '../api'
import { conclusionTag, statusTag } from '../App'

const { Text } = Typography

const CARRIER_CN: Record<string, string> = {
  task_order: '任务单', vendor_code: '厂商代码', materials: '物料照片',
}

/** 受控值防抖（默认 300ms）：停止输入后才参与请求 */
function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

/** 列表查询状态：筛选条件 + 分页，任何筛选变化都回到第 1 页 */
interface Query {
  code: string
  /** 数据核对组筛选（下拉选组后按组名文本传 group_name，不传=不过滤） */
  group_name: string
  last_round: string
  created_by_name: string
  status: string[]
  conclusion: string[]
  date_from?: string
  date_to?: string
  page: number
  pageSize: number
}

const INITIAL_QUERY: Query = {
  code: '', group_name: '', last_round: '', created_by_name: '',
  status: [], conclusion: [], date_from: undefined, date_to: undefined,
  page: 1, pageSize: 20,
}

const STATUS_FILTERS = [
  { value: 'ready', text: '待核验' },
  { value: 'passed', text: '通过(解锁)' },
  { value: 'locked', text: '异常锁定' },
  { value: 'rechecking', text: '整改复检中' },
  { value: 'closed', text: '已关闭' },
]
const CONCLUSION_FILTERS = [
  { value: 'pass', text: '一致通过' },
  { value: 'inconsistent', text: '信息不一致' },
  { value: 'recognition_failed', text: '识别失败' },
]

/** 表头：标题 + 下方筛选输入框 */
const headerWithInput = (label: string, input: ReactNode) => (
  <div>
    <div style={{ marginBottom: 6 }}>{label}</div>
    {input}
  </div>
)

/**
 * 复选框筛选触发器：与其他列一样放在标题下方，外观对齐输入框；
 * 点开弹出复选框面板，勾完点「确定」才调接口，「重置」清空。
 */
function CheckFilterTrigger({
  placeholder, options, value, onChange,
}: {
  placeholder: string
  options: { value: string; text: string }[]
  value: string[]
  onChange: (v: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  // 草稿态：面板内勾选不立即生效，下次打开回到已应用值
  const [draft, setDraft] = useState<string[]>(value)
  useEffect(() => { if (open) setDraft(value) }, [open, value])
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomLeft"
      content={
        <div style={{ minWidth: 132 }}>
          <Checkbox.Group
            value={draft}
            onChange={(v) => setDraft(v as string[])}
            style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            {options.map((o) => <Checkbox key={o.value} value={o.value}>{o.text}</Checkbox>)}
          </Checkbox.Group>
          <Divider style={{ margin: '10px 0 8px' }} />
          <Space>
            <Button size="small" type="primary" onClick={() => { onChange(draft); setOpen(false) }}>确定</Button>
            <Button size="small" onClick={() => { setDraft([]); onChange([]); setOpen(false) }}>重置</Button>
          </Space>
        </div>
      }
    >
      <Input
        size="small" readOnly placeholder={placeholder}
        style={{ cursor: 'pointer' }}
        value={value.map((v) => options.find((o) => o.value === v)?.text ?? v).join('、')}
        suffix={<FilterOutlined style={{ color: value.length ? '#1677ff' : '#bfbfbf' }} />}
      />
    </Popover>
  )
}

/** 可点击的统计卡片：选中时高亮边框与背景，再次点击取消筛选 */
function StatCard({
  title, value, color, active, hint, onClick,
}: {
  title: string
  value: number
  color?: string
  active?: boolean
  hint: string
  onClick: () => void
}) {
  return (
    <Col flex={1}>
      <Tooltip title={hint}>
        <Card
          hoverable
          onClick={onClick}
          style={{
            cursor: 'pointer',
            borderColor: active ? '#1677ff' : undefined,
            background: active ? '#e6f4ff' : undefined,
          }}
        >
          <Statistic title={title} value={value} valueStyle={color ? { color } : undefined} />
        </Card>
      </Tooltip>
    </Col>
  )
}

export default function Records() {
  const nav = useNavigate()
  const [data, setData] = useState<{ total: number; items: any[] }>({ total: 0, items: [] })
  const [stats, setStats] = useState<any>(null)
  const [detail, setDetail] = useState<any>(null)
  // 首次挂载即请求，初值置 true 避免闪一下空表
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState<Query>(INITIAL_QUERY)

  // 表头输入框受控值：即时回显，请求参数用防抖后的值
  const [codeInput, setCodeInput] = useState('')
  const [creatorInput, setCreatorInput] = useState('')
  const code = useDebounced(codeInput)
  const creator = useDebounced(creatorInput)
  // 防抖值写回 query；值未变则跳过，避免挂载时重复请求
  useEffect(() => { setQ((p) => (p.code === code ? p : { ...p, code, page: 1 })) }, [code])
  useEffect(() => { setQ((p) => (p.created_by_name === creator ? p : { ...p, created_by_name: creator, page: 1 })) }, [creator])

  // 核对组下拉选项：选中后以组名文本传 group_name，value 直接用名称
  const [groupOptions, setGroupOptions] = useState<{ value: string; label: string }[]>([])
  const [groupOptionsLoading, setGroupOptionsLoading] = useState(false)
  useEffect(() => {
    setGroupOptionsLoading(true)
    listGroups()
      .then((d) => setGroupOptions((d.items || []).map((g: any) => ({ value: g.name, label: g.name }))))
      .catch(() => {})
      .finally(() => setGroupOptionsLoading(false))
  }, [])

  const load = async () => {
    setLoading(true)
    try {
      setData(await listBatches({
        code: q.code || undefined,
        group_name: q.group_name || undefined,
        // last_round: q.last_round || undefined,
        created_by_name: q.created_by_name || undefined,
        status: q.status.length ? q.status.join(',') : undefined,
        conclusion: q.conclusion.length ? q.conclusion.join(',') : undefined,
        date_from: q.date_from,
        date_to: q.date_to,
        pageNum: q.page,
        pageSize: q.pageSize,
      }))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [q])

  // 统计卡片与列表筛选解耦：挂载时拉一次，刷新按钮手动再拉
  const loadStats = () => getStats().then(setStats).catch(() => {})
  useEffect(() => { loadStats() }, [])

  /** 卡片快捷筛选：只看日期（今日）/ 只看某个状态，互斥切换，不影响其它文本筛选 */
  const today = dayjs().format('YYYY-MM-DD')
  const isTodayActive = q.date_from === today && q.date_to === today && q.status.length === 0
  const isActiveStatus = (s: string) =>
    q.status.length === 1 && q.status[0] === s && !q.date_from && !q.date_to

  const toggleToday = () => setQ((p) => isTodayActive
    ? { ...p, date_from: undefined, date_to: undefined, page: 1 }
    : { ...p, date_from: today, date_to: today, status: [], conclusion: [], page: 1 })
  const toggleStatus = (s: string) => setQ((p) => isActiveStatus(s)
    ? { ...p, status: [], page: 1 }
    : { ...p, status: [s], conclusion: [], date_from: undefined, date_to: undefined, page: 1 })

  const columns = [
    {
      title: headerWithInput('批次号', <Input size="small" allowClear placeholder="批次号/单号" value={codeInput} onChange={(e) => setCodeInput(e.target.value)} />),
      dataIndex: 'code', width: 190,
      render: (v: string, r: any) => <a onClick={() => setDetail(r)}>{v}</a>,
    },
    {
      title: headerWithInput('数据核对组', (
        <Select
          size="small" allowClear showSearch optionFilterProp="label" placeholder="选择核对组"
          style={{ width: '100%' }}
          loading={groupOptionsLoading}
          options={groupOptions}
          value={q.group_name || undefined}
          onChange={(v) => setQ((p) => ({ ...p, group_name: v ?? '', page: 1 }))}
        />
      )),
      dataIndex: 'group_name', width: 180,
      render: (v: string) => <Tag color="blue">{v || '—'}</Tag>,
    },
    {
      title: headerWithInput('状态', (
        <CheckFilterTrigger
          placeholder="筛选状态" options={STATUS_FILTERS} value={q.status}
          onChange={(v) => setQ((p) => ({ ...p, status: v, page: 1 }))}
        />
      )),
      dataIndex: 'status', width: 130,
      render: (s: string) => <Tag color={statusTag(s).color}>{statusTag(s).text}</Tag>,
    },
    {
      title: headerWithInput('结论', (
        <CheckFilterTrigger
          placeholder="筛选结论" options={CONCLUSION_FILTERS} value={q.conclusion}
          onChange={(v) => setQ((p) => ({ ...p, conclusion: v, page: 1 }))}
        />
      )),
      dataIndex: 'conclusion', width: 130,
      render: (c: string) => c ? <Tag color={conclusionTag(c).color}>{conclusionTag(c).text}</Tag> : '—',
    },
    // { title: '生产批号', dataIndex: 'target_lot', render: (v: string) => v || '—' },
    // { title: 'GTIN', dataIndex: 'target_gtin', render: (v: string) => v || '—' },
    // {
    //   title: headerWithInput('轮次', <Input size="small" allowClear placeholder="轮次" value={roundInput} onChange={(e) => setRoundInput(e.target.value)} />),
    //   dataIndex: 'last_round', width: 96, render: (n: number) => n || 0,
    // },
    {
      title: headerWithInput('创建人', <Input size="small" allowClear placeholder="姓名" value={creatorInput} onChange={(e) => setCreatorInput(e.target.value)} />),
      dataIndex: 'creator', width: 120,
    },
    {
      title: (
        <div>
          <div style={{ marginBottom: 6 }}>创建时间</div>
          <Space direction="vertical" size={4}>
            <DatePicker
              size="small" allowClear placeholder="开始日期" style={{ width: 128 }}
              value={q.date_from ? dayjs(q.date_from) : null}
              disabledDate={(d) => !!q.date_to && d.isAfter(dayjs(q.date_to), 'day')}
              onChange={(d) => setQ((p) => ({ ...p, date_from: d ? d.format('YYYY-MM-DD') : undefined, page: 1 }))}
            />
            <DatePicker
              size="small" allowClear placeholder="结束日期" style={{ width: 128 }}
              value={q.date_to ? dayjs(q.date_to) : null}
              disabledDate={(d) => !!q.date_from && d.isBefore(dayjs(q.date_from), 'day')}
              onChange={(d) => setQ((p) => ({ ...p, date_to: d ? d.format('YYYY-MM-DD') : undefined, page: 1 }))}
            />
          </Space>
        </div>
      ),
      dataIndex: 'created_at', width: 150,
      render: (v: string) => v?.replace('T', ' ').slice(0, 19),
    },
    {
      title: '操作', width: 170,
      render: (_: any, r: any) => (
        <Space size={4}>
          <Button
            size="small" type="primary" ghost icon={<MessageOutlined />}
            onClick={() => nav(`/chat/${r.id}`)}
          >
            {r.status === 'closed' ? '查看会话' : '继续核验'}
          </Button>
          <Button size="small" onClick={() => setDetail(r)}>详情</Button>
        </Space>
      ),
    },
  ]

  return (
    <div>
      {stats && (
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col flex={1}><Card><Statistic title="批次总数" value={stats.total} /></Card></Col>
          <StatCard title="今日新增" value={stats.today} active={isTodayActive}
            hint={isTodayActive ? '点击取消今日筛选' : '点击筛选今日创建的批次'} onClick={toggleToday} />
          <StatCard title="通过(解锁)" value={stats.passed} color="#52c41a" active={isActiveStatus('passed')}
            hint={isActiveStatus('passed') ? '点击取消筛选' : '点击筛选通过(解锁)的批次'}
            onClick={() => toggleStatus('passed')} />
          <StatCard title="异常锁定" value={stats.locked} color="#ff4d4f" active={isActiveStatus('locked')}
            hint={isActiveStatus('locked') ? '点击取消筛选' : '点击筛选异常锁定的批次'}
            onClick={() => toggleStatus('locked')} />
          <StatCard title="整改复检中" value={stats.rechecking} color="#faad14" active={isActiveStatus('rechecking')}
            hint={isActiveStatus('rechecking') ? '点击取消筛选' : '点击筛选整改复检中的批次'}
            onClick={() => toggleStatus('rechecking')} />
          {/* <Col flex={1}><Card><Statistic title="未处理告警" value={stats.open_alerts} valueStyle={{ color: '#ff4d4f' }} /></Card></Col> */}
        </Row>
      )}
      <Card
        title="核验记录（数据核对批次）"
        extra={<Button icon={<ReloadOutlined />} onClick={() => { load(); loadStats() }}>刷新</Button>}
      >
        <Table rowKey="id" columns={columns as any} dataSource={data.items} loading={loading}
          scroll={{ x: 1120 }}
          pagination={{
            current: q.page,
            pageSize: q.pageSize,
            total: data.total,
            showSizeChanger: true,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => setQ((prev) => ({ ...prev, page: p, pageSize: ps ?? 20 })),
          }} />
      </Card>

      <Drawer width={960} open={!!detail} onClose={() => setDetail(null)}
        title={detail ? `核验批次 ${detail.code}（${detail.group_name || ''}）` : ''}>
        {detail && <Detail id={detail.id} onChat={() => nav(`/chat/${detail.id}`)} />}
      </Drawer>
    </div>
  )
}

function BaselineFields({ title, fields }: { title: string; fields: any }) {
  const entries = Object.entries(fields || {})
  return (
    <Card size="small" type="inner" title={title} style={{ marginBottom: 8 }}>
      {entries.length === 0 ? (
        <Text type="secondary">无基线数据</Text>
      ) : (
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          {entries.map(([k, v]) => (
            <div key={k} style={{ fontSize: 13 }}>
              <Text type="secondary">{k}：</Text>
              <Text strong style={{ whiteSpace: 'pre-wrap' }}>
                {Array.isArray(v) ? v.join('、') : (v === null || v === undefined || v === '') ? '—' : String(v)}
              </Text>
            </div>
          ))}
        </Space>
      )}
    </Card>
  )
}

function Detail({ id, onChat }: { id: number; onChat: () => void }) {
  const [d, setD] = useState<any>(null)
  useEffect(() => { getBatch(id).then(setD) }, [id])

  if (!d) return null
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Button type="primary" ghost icon={<MessageOutlined />} onClick={onChat}>
        进入 AI 核验会话
      </Button>

      <Descriptions bordered size="small" column={2}
        items={[
          { key: 'g', label: '数据核对组', children: <Tag color="blue">{d.group_name}</Tag> },
          { key: 's', label: '状态', children: <Tag color={statusTag(d.status).color}>{statusTag(d.status).text}</Tag> },
          { key: 'c', label: '结论', children: d.conclusion ? <Tag color={conclusionTag(d.conclusion).color}>{conclusionTag(d.conclusion).text}</Tag> : '—' },
          { key: 'r', label: '核验轮次', children: d.last_round },
          { key: 'lot', label: '本次核验批号', children: d.target_lot || '—' },
          { key: 'gtin', label: '本次核验GTIN', children: d.target_gtin || '—' },
          { key: 'f', label: '异常原因', span: 2, children: <Text type="danger">{d.fail_reason || '—'}</Text> },
        ]}
      />

      <div>
        <BaselineFields title="生产任务单（基线）" fields={d.baseline?.task_order} />
        <BaselineFields title="厂商代码（基线）" fields={d.baseline?.vendor_code} />
      </div>

      {d.comparisons?.length > 0 && (
        <Card size="small" type="inner" title={`第 ${d.last_round} 轮逐行比对结果`}>
          <Table
            rowKey="id" size="small" pagination={false}
            dataSource={d.comparisons}
            columns={[
              { title: '行号', dataIndex: 'row_no', width: 64, render: (n: number) => <Tag>第{n}行</Tag> },
              { title: '比对字段', dataIndex: 'field_label', render: (v: string) => <Text style={{ fontSize: 12 }}>{v}</Text> },
              {
                title: '结果', dataIndex: 'result', width: 90,
                render: (r: string) => <Tag color={r === 'pass' ? 'success' : r === 'fail' ? 'error' : 'default'}>
                  {r === 'pass' ? '一致' : r === 'fail' ? '不一致' : '未比对'}
                </Tag>,
              },
              { title: '说明', dataIndex: 'remark', render: (v: string, r: any) => (
                <Text type={r.result === 'fail' ? 'danger' : undefined} style={{ fontSize: 12 }}>{v}</Text>
              ) },
            ]}
          />
        </Card>
      )}

      {d.alerts?.length > 0 && (
        <Card size="small" type="inner" title="告警">
          <Timeline
            items={d.alerts.map((a: any) => ({
              color: a.status === 'open' ? 'red' : 'green',
              children: <span>[{a.status === 'open' ? '未处理' : '已关闭'}] {a.message} <Text type="secondary">{a.created_at?.replace('T', ' ').slice(0, 19)}</Text></span>,
            }))}
          />
        </Card>
      )}

      {d.reworks?.length > 0 && (
        <Card size="small" type="inner" title="整改记录">
          <Timeline
            items={d.reworks.map((r: any) => ({
              color: 'blue',
              children: <span>第{r.round_no}轮后整改：<Text type="danger">{r.reason}</Text> → {r.action}</span>,
            }))}
          />
        </Card>
      )}

      <Card size="small" type="inner" title="上传照片（审计留痕）">
        <Space wrap>
          {d.images?.map((i: any) => (
            <div key={i.id}>
              <Image src={i.url} width={160} height={160}
                style={{ objectFit: 'cover', border: '1px solid #eee', borderRadius: 8 }} />
              <div style={{ textAlign: 'center' }}>
                <Tag>{CARRIER_CN[i.carrier_type] || i.carrier_type}{i.round_no ? `（第${i.round_no}轮）` : '（基线）'}</Tag>
              </div>
            </div>
          ))}
          {(!d.images || d.images.length === 0) && <Empty description="无照片" />}
        </Space>
      </Card>
    </Space>
  )
}
