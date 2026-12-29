import { useEffect, useState, type ReactNode } from 'react'
import { Button, Card, DatePicker, Input, Space, Table, Tag } from 'antd'
import dayjs from 'dayjs'
import { ReloadOutlined } from '@ant-design/icons'
import { listAuditLogs } from '../api'

const ACTION_COLORS: Record<string, string> = {
  batch_create: 'blue', baseline_upload: 'cyan', baseline_edit: 'orange',
  target_set: 'geekblue', image_upload: 'cyan', ai_recognize: 'purple',
  verify_pass: 'success', verify_fail: 'error', rework_submit: 'warning',
  batch_close: 'default', config_update: 'orange', config_reset: 'magenta',
  user_create: 'green', user_update: 'green', user_reset_password: 'gold',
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
  username: string
  action: string
  target: string
  detail: string
  ip: string
  date_from?: string
  date_to?: string
  page: number
  pageSize: number
}

const INITIAL_QUERY: Query = {
  username: '', action: '', target: '', detail: '', ip: '',
  date_from: undefined, date_to: undefined,
  page: 1, pageSize: 30,
}

/** 表头：标题 + 下方筛选输入框 */
const headerWithInput = (label: string, input: ReactNode) => (
  <div>
    <div style={{ marginBottom: 6 }}>{label}</div>
    {input}
  </div>
)

export default function AuditLogs() {
  const [data, setData] = useState<{ total: number; items: any[] }>({ total: 0, items: [] })
  // 首次挂载即请求，初值置 true 避免闪一下空表
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState<Query>(INITIAL_QUERY)

  // 表头输入框受控值：即时回显，请求参数用防抖后的值；值未变则跳过，避免重复请求
  const [usernameInput, setUsernameInput] = useState('')
  const [actionInput, setActionInput] = useState('')
  const [targetInput, setTargetInput] = useState('')
  const [detailInput, setDetailInput] = useState('')
  const [ipInput, setIpInput] = useState('')
  const username = useDebounced(usernameInput)
  const action = useDebounced(actionInput)
  const target = useDebounced(targetInput)
  const detail = useDebounced(detailInput)
  const ip = useDebounced(ipInput)
  useEffect(() => { setQ((p) => (p.username === username ? p : { ...p, username, page: 1 })) }, [username])
  useEffect(() => { setQ((p) => (p.action === action ? p : { ...p, action, page: 1 })) }, [action])
  useEffect(() => { setQ((p) => (p.target === target ? p : { ...p, target, page: 1 })) }, [target])
  useEffect(() => { setQ((p) => (p.detail === detail ? p : { ...p, detail, page: 1 })) }, [detail])
  useEffect(() => { setQ((p) => (p.ip === ip ? p : { ...p, ip, page: 1 })) }, [ip])

  const load = async () => {
    setLoading(true)
    try {
      setData(await listAuditLogs({
        username: q.username || undefined,
        action: q.action || undefined,
        target: q.target || undefined,
        detail: q.detail || undefined,
        ip: q.ip || undefined,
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

  return (
    <Card
      title="审计日志（图片上传 / AI 解析 / 数据比对 / 人工修改 全程留痕）"
      extra={<Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>}
    >
      <Table
        rowKey="id"
        size="small"
        dataSource={data.items}
        loading={loading}
        scroll={{ x: 1160 }}
        pagination={{
          current: q.page,
          pageSize: q.pageSize,
          total: data.total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, ps) => setQ((prev) => ({ ...prev, page: p, pageSize: ps ?? 30 })),
        }}
        columns={[
          {
            title: (
              <div>
                <div style={{ marginBottom: 6 }}>时间</div>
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
            dataIndex: 'created_at', width: 180,
            render: (v: string) => v?.replace('T', ' ').slice(0, 19),
          },
          {
            title: headerWithInput('操作人', <Input size="small" allowClear placeholder="姓名" value={usernameInput} onChange={(e) => setUsernameInput(e.target.value)} />),
            dataIndex: 'username', width: 130,
          },
          {
            title: headerWithInput('动作', <Input size="small" allowClear placeholder="如 release" value={actionInput} onChange={(e) => setActionInput(e.target.value)} />),
            dataIndex: 'action', width: 170,
            render: (a: string) => <Tag color={ACTION_COLORS[a] || 'default'}>{a}</Tag>,
          },
          {
            title: headerWithInput('对象', <Input size="small" allowClear placeholder="批次/组/用户" value={targetInput} onChange={(e) => setTargetInput(e.target.value)} />),
            dataIndex: 'target', width: 180,
          },
          {
            title: headerWithInput('详情', <Input size="small" allowClear placeholder="关键词" value={detailInput} onChange={(e) => setDetailInput(e.target.value)} />),
            dataIndex: 'detail',
          },
          {
            title: headerWithInput('IP', <Input size="small" allowClear placeholder="来源 IP" value={ipInput} onChange={(e) => setIpInput(e.target.value)} />),
            dataIndex: 'ip', width: 150,
          },
        ]}
      />
    </Card>
  )
}
