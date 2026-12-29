import { useEffect, useState } from 'react'
import { Button, Card, Input, Space, Table, Tag } from 'antd'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { listAuditLogs } from '../api'

const ACTION_COLORS: Record<string, string> = {
  batch_create: 'blue', baseline_upload: 'cyan', baseline_edit: 'orange',
  target_set: 'geekblue', image_upload: 'cyan', ai_recognize: 'purple',
  verify_pass: 'success', verify_fail: 'error', rework_submit: 'warning',
  batch_close: 'default', config_update: 'orange', config_reset: 'magenta',
  user_create: 'green', user_update: 'green', user_reset_password: 'gold',
}

export default function AuditLogs() {
  const [data, setData] = useState<{ total: number; items: any[] }>({ total: 0, items: [] })
  const [action, setAction] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(30)
  // 首次挂载即请求，初值置 true 避免闪一下空表
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      setData(await listAuditLogs({ action, pageNum: page, pageSize }))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [page, pageSize])

  /** 查询：回到第一页重新拉取（已在第一页时直接刷新） */
  const search = () => {
    if (page === 1) load()
    else setPage(1)
  }

  return (
    <Card
      title="审计日志（图片上传 / AI 解析 / 数据比对 / 人工修改 全程留痕）"
      extra={
        <Space>
          <Input
            placeholder="按动作筛选，如 verify"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            onPressEnter={search}
            style={{ width: 200 }}
          />
          <Button icon={<SearchOutlined />} onClick={search}>查询</Button>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
        </Space>
      }
    >
      <Table
        rowKey="id"
        size="small"
        dataSource={data.items}
        loading={loading}
        pagination={{
          current: page,
          pageSize,
          total: data.total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, ps) => { setPage(p); setPageSize(ps ?? 30) },
        }}
        columns={[
          { title: '时间', dataIndex: 'created_at', width: 180, render: (v: string) => v?.replace('T', ' ').slice(0, 19) },
          { title: '操作人', dataIndex: 'username', width: 120 },
          {
            title: '动作', dataIndex: 'action', width: 170,
            render: (a: string) => <Tag color={ACTION_COLORS[a] || 'default'}>{a}</Tag>,
          },
          { title: '对象', dataIndex: 'target', width: 160 },
          { title: '详情', dataIndex: 'detail' },
          { title: 'IP', dataIndex: 'ip', width: 130 },
        ]}
      />
    </Card>
  )
}
