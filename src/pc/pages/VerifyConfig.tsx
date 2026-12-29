import { useEffect, useState } from 'react'
import { Button, Card, Input, Popconfirm, Space, Switch, Table, Tabs, message } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import {
  addReleaseReason, addReworkReason, deleteReleaseReason, deleteReworkReason,
  errMsg, getReleaseReasons, getReworkReasons, updateReleaseReason, updateReworkReason,
} from '../api'

interface ConfigRow {
  key: number
  text: string
  /** 是否启用，关联后端 is_active */
  active: boolean
}

interface ConfigListProps {
  /** 列标题与输入框占位文案，如「异常原因」「放行理由」 */
  label: string
  rows: ConfigRow[]
  onChange: (rows: ConfigRow[]) => void
  loading?: boolean
  /** 以下回调存在时走后端接口，否则仅更新本地状态 */
  onCreate?: (text: string, active: boolean) => Promise<void>
  onUpdate?: (key: number, text: string) => Promise<void>
  onDelete?: (key: number) => Promise<void>
  onToggleActive?: (key: number, active: boolean) => Promise<void>
}

function ConfigList({ label, rows, onChange, loading, onCreate, onUpdate, onDelete, onToggleActive }: ConfigListProps) {
  const [input, setInput] = useState('')
  const [newActive, setNewActive] = useState(true)
  const [editingKey, setEditingKey] = useState<number | null>(null)
  const [editingText, setEditingText] = useState('')
  const [saving, setSaving] = useState(false)

  const resetInput = () => {
    setInput('')
    setNewActive(true)
  }

  const add = async () => {
    const text = input.trim()
    if (!text) {
      message.warning(`请输入${label}`)
      return
    }
    if (rows.some((r) => r.text === text)) {
      message.warning(`${label}「${text}」已存在`)
      return
    }
    if (onCreate) {
      setSaving(true)
      try {
        await onCreate(text, newActive)
        resetInput()
      } catch (e) {
        message.error(errMsg(e))
      } finally {
        setSaving(false)
      }
      return
    }
    const nextKey = rows.length ? Math.max(...rows.map((r) => r.key)) + 1 : 1
    onChange([...rows, { key: nextKey, text, active: newActive }])
    resetInput()
  }

  const remove = async (key: number) => {
    if (onDelete) {
      try {
        await onDelete(key)
      } catch (e) {
        message.error(errMsg(e))
      }
      return
    }
    onChange(rows.filter((r) => r.key !== key))
  }

  const startEdit = (r: ConfigRow) => {
    setEditingKey(r.key)
    setEditingText(r.text)
  }

  const saveEdit = async () => {
    const text = editingText.trim()
    if (!text) {
      message.warning(`请输入${label}`)
      return
    }
    if (onUpdate && editingKey != null) {
      try {
        await onUpdate(editingKey, text)
        setEditingKey(null)
      } catch (e) {
        message.error(errMsg(e))
      }
      return
    }
    onChange(rows.map((r) => (r.key === editingKey ? { ...r, text } : r)))
    setEditingKey(null)
  }

  const toggleActive = async (key: number, checked: boolean) => {
    if (onToggleActive) {
      try {
        await onToggleActive(key, checked)
      } catch (e) {
        message.error(errMsg(e))
      }
      return
    }
    onChange(rows.map((row) => (row.key === key ? { ...row, active: checked } : row)))
  }

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Space>
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPressEnter={add}
          placeholder={`请输入${label}`}
          style={{ width: 320 }}
        />
        <Space size={6}>
          <span>是否启用</span>
          <Switch
            checked={newActive}
            onChange={setNewActive}
            checkedChildren="启用"
            unCheckedChildren="停用"
          />
        </Space>
        <Button type="primary" icon={<PlusOutlined />} loading={saving} onClick={add}>
          新增
        </Button>
      </Space>
      <Table<ConfigRow>
        size="middle"
        loading={loading}
        dataSource={rows}
        pagination={false}
        columns={[
          {
            title: '序号',
            key: 'index',
            width: 70,
            render: (_, __, index) => index + 1,
          },
          {
            title: label,
            dataIndex: 'text',
            render: (v: string, r) =>
              editingKey === r.key ? (
                <Space.Compact style={{ width: 360 }}>
                  <Input value={editingText} onChange={(e) => setEditingText(e.target.value)} onPressEnter={saveEdit} />
                  <Button type="primary" onClick={saveEdit}>
                    保存
                  </Button>
                  <Button onClick={() => setEditingKey(null)}>取消</Button>
                </Space.Compact>
              ) : (
                v
              ),
          },
          {
            title: '是否启用',
            dataIndex: 'active',
            width: 100,
            render: (v: boolean, r) => (
              <Switch
                checked={v}
                checkedChildren="启用"
                unCheckedChildren="停用"
                onChange={(checked) => toggleActive(r.key, checked)}
              />
            ),
          },
          {
            title: '操作',
            key: 'action',
            width: 160,
            render: (_, r) => (
              <Space>
                <Button size="small" icon={<EditOutlined />} onClick={() => startEdit(r)}>
                  修改
                </Button>
                <Popconfirm title={`确定删除该${label}？`} onConfirm={() => remove(r.key)}>
                  <Button size="small" danger icon={<DeleteOutlined />}>
                    删除
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
    </Space>
  )
}

export default function VerifyConfig() {
  const [tab, setTab] = useState('rectify')
  const [rectifyRows, setRectifyRows] = useState<ConfigRow[]>([])
  const [releaseRows, setReleaseRows] = useState<ConfigRow[]>([])
  // 首次挂载即拉取两个 tab 的数据，初值置 true 避免闪一下空表
  const [loading, setLoading] = useState(true)
  const [releaseLoading, setReleaseLoading] = useState(true)

  // 「录入整改」数据来自后端：{ items: [{ id, code, label, ... }] }，label 即异常原因
  const loadRectify = async () => {
    setLoading(true)
    try {
      const data = await getReworkReasons()
      const rows: ConfigRow[] = (data?.items ?? [])
        .slice()
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((it: any) => ({ key: it.id, text: it.label, active: !!it.is_active }))
      setRectifyRows(rows)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setLoading(false)
    }
  }
  // 「人工放行」数据来自后端：{ items: [{ id, code, label, is_active, ... }] }，label 即放行理由
  const loadRelease = async () => {
    setReleaseLoading(true)
    try {
      const data = await getReleaseReasons()
      const rows: ConfigRow[] = (data?.items ?? [])
        .slice()
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((it: any) => ({ key: it.id, text: it.label, active: !!it.is_active }))
      setReleaseRows(rows)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setReleaseLoading(false)
    }
  }

  useEffect(() => {
    loadRectify()
    loadRelease()
  }, [])

  // 「录入整改」增删改接入后端接口，成功后重新拉取列表
  const handleCreate = async (text: string, active: boolean) => {
    await addReworkReason({ label: text, is_active: active })
    message.success('已新增')
    await loadRectify()
  }
  const handleUpdate = async (id: number, text: string) => {
    await updateReworkReason(id, { label: text })
    message.success('已修改')
    await loadRectify()
  }
  const handleDelete = async (id: number) => {
    await deleteReworkReason(id)
    message.success('已删除')
    await loadRectify()
  }
  const handleToggleActive = async (id: number, active: boolean) => {
    await updateReworkReason(id, { is_active: active })
    await loadRectify()
  }

  // 「人工放行」增删改接入后端接口，成功后重新拉取列表
  const handleReleaseCreate = async (text: string, active: boolean) => {
    await addReleaseReason({ label: text, is_active: active })
    message.success('已新增')
    await loadRelease()
  }
  const handleReleaseUpdate = async (id: number, text: string) => {
    await updateReleaseReason(id, { label: text })
    message.success('已修改')
    await loadRelease()
  }
  const handleReleaseDelete = async (id: number) => {
    await deleteReleaseReason(id)
    message.success('已删除')
    await loadRelease()
  }
  const handleReleaseToggleActive = async (id: number, active: boolean) => {
    await updateReleaseReason(id, { is_active: active })
    await loadRelease()
  }

  return (
    <Card title="校验配置">
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'rectify',
            label: '录入整改',
            children: (
              <ConfigList
                label="异常原因"
                rows={rectifyRows}
                onChange={setRectifyRows}
                loading={loading}
                onCreate={handleCreate}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
                onToggleActive={handleToggleActive}
              />
            ),
          },
          {
            key: 'release',
            label: '人工放行',
            children: (
              <ConfigList
                label="放行理由"
                rows={releaseRows}
                onChange={setReleaseRows}
                loading={releaseLoading}
                onCreate={handleReleaseCreate}
                onUpdate={handleReleaseUpdate}
                onDelete={handleReleaseDelete}
                onToggleActive={handleReleaseToggleActive}
              />
            ),
          },
        ]}
      />
    </Card>
  )
}
