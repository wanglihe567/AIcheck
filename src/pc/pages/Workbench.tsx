import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, Button, Card, Input, Modal, Space, Steps, Typography, message } from 'antd'
import { ArrowRightOutlined, ExclamationCircleFilled, ScanOutlined } from '@ant-design/icons'
import { createBatch, createBatchAuto, errMsg } from '../api'

const { Text } = Typography

/** detail 可能是字符串或对象，统一取出可展示文案 */
function detailText(detail: any, fallback: string): string {
  if (!detail) return fallback
  if (typeof detail === 'string') return detail
  return detail.message || fallback
}

export default function Workbench() {
  const nav = useNavigate()
  // 第一步：扫一扫 / 手动输入任务单号，确认后调 POST /batches/auto 一键创建批次 / 恢复现场
  const [orderNo, setOrderNo] = useState('')
  const [submitting, setSubmitting] = useState(false)

  /** 409 group_ambiguous 兜底：用选中的核对组走老接口创建批次（target_lot 可空，由后端补全） */
  const createWithGroup = async (groupId: number) => {
    setSubmitting(true)
    try {
      const d = await createBatch({ group_id: groupId, target_lot: '' })
      message.success(`批次 ${d.code} 已就绪，进入 AI 核验会话`)
      nav(`/chat/${d.id}`)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setSubmitting(false)
    }
  }

  /** 409 group_ambiguous：列出候选核对组让用户选一个 */
  const handleAmbiguous = (detail: any) => {
    const candidates = detail?.candidates || []
    Modal.confirm({
      title: '匹配到多个核对组',
      icon: <ExclamationCircleFilled style={{ color: '#faad14' }} />,
      width: 480,
      content: (
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          <Text>{detail?.message || '该任务单匹配到多个数据核对组，请选择一个继续'}</Text>
          {candidates.map((c: any) => (
            <Button
              key={c.id}
              block
              onClick={() => {
                Modal.destroyAll()
                createWithGroup(c.id)
              }}
            >
              {c.name}
            </Button>
          ))}
          <Text type="secondary" style={{ fontSize: 12 }}>
            若以上核对组实为重复，请联系管理员在「数据核对组」中合并
          </Text>
        </Space>
      ),
      okButtonProps: { style: { display: 'none' } },
      cancelText: '取消',
    })
  }

  /**
   * 主入口：POST /batches/auto（按任务单号一键创建批次，自动匹配核对组 + 金蝶取基线）。
   * 幂等：同任务单号存在未关闭批次时直接返回该批次（重复扫码 = 恢复现场）。
   */
  const submit = async () => {
    const no = orderNo.trim()
    if (!no) {
      message.warning('请先扫描或输入任务单号')
      return
    }
    if (submitting) return
    setSubmitting(true)
    try {
      const d = await createBatchAuto(no)
      message.success(`批次 ${d.code} 已就绪，进入 AI 核验会话`)
      nav(`/chat/${d.id}`)
    } catch (e: any) {
      const status = e?.response?.status
      const detail = e?.response?.data?.detail
      if (status === 409 && detail && typeof detail === 'object') {
        if (detail.code === 'group_not_found') {
          Modal.confirm({
            title: '该品牌花色未建组',
            icon: <ExclamationCircleFilled style={{ color: '#ff4d4f' }} />,
            content: (
              <Space direction="vertical" size={6}>
                <Text>{detail.message || '未找到匹配的数据核对组'}</Text>
                {(detail.brand || detail.series) && (
                  <Text>品牌：{detail.brand || '—'}　花色：{detail.series || '—'}</Text>
                )}
                {detail.suggested_group_name && <Text>建议组名：{detail.suggested_group_name}</Text>}
              </Space>
            ),
            okText: '去建组',
            cancelText: '知道了',
            // 带上任务单号：建组后在「数据核对组」点确定时同步拉取金蝶包装图
            onOk: () => nav(`/groups?new=${encodeURIComponent(detail.suggested_group_name || '')}&order=${encodeURIComponent(no)}`),
          })
        } else if (detail.code === 'group_ambiguous') {
          handleAmbiguous(detail)
        } else if (detail.code === 'group_not_ready') {
          Modal.confirm({
            title: '核对组未配置比对行',
            icon: <ExclamationCircleFilled style={{ color: '#ff4d4f' }} />,
            content: (
              <Space direction="vertical" size={6}>
                <Text>{detail.message || '组已创建但未配置比对行'}</Text>
                <Text>请到「数据核对组」完成行配置后重试</Text>
              </Space>
            ),
            okText: '去组配置',
            cancelText: '知道了',
            onOk: () => nav('/groups'),
          })
        } else {
          message.error(detailText(detail, '创建批次失败'))
        }
      } else {
        // 400（单号为空 / 基线交叉校验失败明细）、502（金蝶查询失败）：detail 为字符串，原样提示，可重试
        message.error(typeof detail === 'string' ? detail : errMsg(e))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <Card styles={{ body: { paddingBottom: 12 } }} style={{ marginBottom: 16 }}>
        <Steps
          current={0}
          items={[
            { title: '扫一扫任务单' },
            { title: '三合一 AI 核验' },
          ]}
        />
      </Card>

      <Card title="第一步：扫一扫任务单">
        <Alert
          type="warning" showIcon style={{ marginBottom: 16 }}
          message="第一步（共两步）：扫描生产任务单二维码，一键创建批次并进入 AI 核验；重复扫码将自动恢复未关闭的批次"
        />
        <Space.Compact style={{ width: '100%', maxWidth: 640 }}>
          <Input
            size="large"
            prefix={<ScanOutlined />}
            placeholder="扫码枪扫描结果会自动回填，也可手动输入任务单号"
            value={orderNo}
            onChange={(e) => setOrderNo(e.target.value)}
            onPressEnter={submit}
            allowClear
          />
          <Button
            type="primary"
            size="large"
            icon={<ArrowRightOutlined />}
            loading={submitting}
            disabled={!orderNo.trim()}
            onClick={submit}
          >
            创建批次并进入AI核验
          </Button>
        </Space.Compact>
        <div style={{ marginTop: 12 }}>
          <Text type="secondary">
            系统按任务单号自动匹配数据核对组并从金蝶拉取基线；同一任务单号存在未关闭批次时直接恢复该批次，
            也可在「核验记录」中回到聊天页继续核验。
          </Text>
        </div>
      </Card>
    </div>
  )
}


