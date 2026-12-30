import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ExclamationCircleFilled } from '@ant-design/icons'
import { Button, Dialog, Input, SafeArea, Toast } from 'antd-mobile'
import QrScanner from '@/components/QrScanner'
import { createBatch, createBatchAuto } from '@/api/batches'
import type { AutoBatchErrorDetail } from '@/api/batches'
import { warmupWeworkSDK } from '@/utils/wework'
import './detect.css'

/** 页面标题，按业务替换 */
const PAGE_TITLE = '初始化基线'

// 任务单号暂存：去建组 / 去配置跳转后返回扫一扫时保留输入，可直接继续核验
const SCAN_CODE_KEY = 'new_agent_scan_code'

export default function Detect() {
  const navigate = useNavigate()
  // 扫一扫结果（任务单号）：确认后调 POST /batches/auto 一键创建批次 / 恢复现场
  const [scanCode, setScanCodeState] = useState(() => localStorage.getItem(SCAN_CODE_KEY) || '')
  // 手动输入模式：输入了单号（或恢复暂存输入）时，卡片内按钮变为「创建批次并进入AI核验」；
  // 扫码模式下没有手动确认按钮，扫码成功直接调接口
  const [manual, setManual] = useState(() => !!localStorage.getItem(SCAN_CODE_KEY))
  const [scanning, setScanning] = useState(false)
  const [creating, setCreating] = useState(false)

  /** 更新任务单号并同步暂存 */
  const setScanCode = (v: string) => {
    setScanCodeState(v)
    if (v) localStorage.setItem(SCAN_CODE_KEY, v)
    else localStorage.removeItem(SCAN_CODE_KEY)
  }

  useEffect(() => {
    // 预热企微 JS-SDK，保证点击时已是就绪状态（iOS 需要同步可用的通道）
    warmupWeworkSDK()
  }, [])

  /** detail 可能是字符串或对象，统一取出可展示文案 */
  const detailText = (detail: any, fallback: string) => {
    if (!detail) return fallback
    if (typeof detail === 'string') return detail
    return detail.message || fallback
  }

  /** 409 group_ambiguous 兜底：用选中的核对组走老接口创建批次（target_lot 可空，由后端补全） */
  const createWithGroup = async (groupId: number) => {
    setCreating(true)
    try {
      const batch = await createBatch({ group_id: groupId, target_lot: '' })
      localStorage.removeItem(SCAN_CODE_KEY)
      navigate(`/verify/${batch.id}`)
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: detailText(e?.response?.data?.detail, '创建批次失败') })
    } finally {
      setCreating(false)
    }
  }

  /** 409 group_ambiguous：列出候选核对组让用户选一个 */
  const handleAmbiguous = (detail: AutoBatchErrorDetail) => {
    const candidates = detail.candidates || []
    Dialog.show({
      title: '匹配到多个核对组',
      content: (
        <div className="ambiguous-dialog">
          <p className="ambiguous-dialog__tip">
            {detail.message || '该任务单匹配到多个数据核对组，请选择一个继续'}
          </p>
          {candidates.map((c) => (
            <Button
              key={c.id}
              block
              color="primary"
              fill="outline"
              className="ambiguous-dialog__item"
              onClick={() => {
                Dialog.clear()
                createWithGroup(c.id)
              }}
            >
              {c.name}
            </Button>
          ))}
          <p className="ambiguous-dialog__sub">若以上核对组实为重复，请联系管理员在电脑端合并</p>
        </div>
      ),
      closeOnAction: true,
      actions: [{ key: 'cancel', text: '取消' }]
    })
  }

  /**
   * 主入口：POST /batches/auto（按任务单号一键创建批次）。
   * 幂等：同任务单号存在未关闭批次时直接返回该批次（重复扫码 = 恢复现场）。
   * 成功返回体与批次详情一致，直接跳转聊天核验页。
   * orderNoArg：扫码成功直接提交时显式传入（state 异步更新，不能依赖 scanCode）。
   */
  const handleCreateBatch = async (orderNoArg?: string) => {
    const orderNo = (orderNoArg ?? scanCode).trim()
    if (!orderNo) {
      Toast.show({ content: '请先扫描或输入任务单号' })
      return
    }
    if (creating) return
    setCreating(true)
    try {
      const batch = await createBatchAuto(orderNo)
      // 批次创建成功，单号已落到批次上，清除暂存避免下次进入误恢复
      localStorage.removeItem(SCAN_CODE_KEY)
      navigate(`/verify/${batch.id}`)
    } catch (e: any) {
      const status = e?.response?.status
      const detail = e?.response?.data?.detail
      if (status === 409 && detail && typeof detail === 'object') {
        switch (detail.code) {
          case 'group_not_found':
            // 与 PC 端一致：提供「去建组」，跳转核对组页并预填建议组名（需管理员权限）
            Dialog.confirm({
              title: '该品牌花色未建组',
              content: (
                <div className="auto-error-dialog">
                  <p>{detail.message || '未找到匹配的数据核对组'}</p>
                  {(detail.brand || detail.series) && (
                    <p>
                      品牌：{detail.brand || '—'}　花色：{detail.series || '—'}
                    </p>
                  )}
                  {detail.suggested_group_name && (
                    <p>建议组名：{detail.suggested_group_name}</p>
                  )}
                </div>
              ),
              confirmText: '去建组',
              cancelText: '知道了',
              // 带上任务单号：建组后在「数据核对组」点确定时同步拉金蝶包装图，下一步自动生成外观提示
              onConfirm: () =>
                navigate(`/groups?new=${encodeURIComponent(detail.suggested_group_name || '')}&order=${encodeURIComponent(orderNo)}`)
            })
            break
          case 'group_ambiguous':
            handleAmbiguous(detail)
            break
          case 'group_not_ready':
            // 与 PC 端一致：提供「去配置」，跳转核对组页完成比对行配置
            Dialog.confirm({
              title: '核对组未配置比对行',
              content: (
                <div className="auto-error-dialog">
                  <p>{detail.message || '组已创建但未配置比对行'}</p>
                  <p>请到「数据核对组」完成行配置后重试</p>
                </div>
              ),
              confirmText: '去配置',
              cancelText: '知道了',
              onConfirm: () => navigate('/groups')
            })
            break
          default:
            Toast.show({ icon: 'fail', content: detailText(detail, '创建批次失败') })
        }
      } else {
        // 400（单号为空 / 基线交叉校验失败明细）、502（金蝶查询失败）：detail 为字符串，原样 toast，可重试
        Toast.show({ icon: 'fail', content: detailText(detail, e?.message || '创建批次失败，请重试') })
      }
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="detect-page">
      <header className="detect-page__header">
        <div className="detect-page__title-row">
          <h1 className="detect-page__title">{PAGE_TITLE}</h1>
          <button type="button" className="detect-page__groups-entry" onClick={() => navigate('/groups')}>
            数据核对组
          </button>
        </div>
        <p className="detect-page__subtitle detect-page__subtitle--warn">
          <ExclamationCircleFilled className="warn-tip-icon" />
          第一步（共两步）：扫描生产任务单二维码，一键创建批次并进入 AI 核验；重复扫码将自动恢复未关闭的批次
        </p>
      </header>

      <main className="detect-page__body">
        <section className="upload-card">
          <header className="upload-card__header">
            <span className="upload-card__index">1</span>
            <div className="upload-card__titles">
              <h3 className="upload-card__title">扫一扫任务单</h3>
              <p className="upload-card__desc upload-card__desc--warn">
                <ExclamationCircleFilled className="warn-tip-icon" />
                扫描生产任务单上的二维码，自动回填任务单号
              </p>
            </div>
          </header>

          <div className="scan-mode">
            <div className="scan-mode__field">
              <div className="scan-mode__label">任务单号</div>
              <div className="scan-mode__row">
                <Input
                  value={scanCode}
                  onChange={(v) => { setScanCode(v); setManual(!!v.trim()) }}
                  placeholder="扫码结果会自动回填，也可手动输入"
                  clearable
                />
                <button type="button" className="scan-mode__clear" onClick={() => { setScanCode(''); setManual(false) }} disabled={!scanCode}>
                  清空
                </button>
              </div>
            </div>

            <div className="scan-mode__actions">
              {manual ? (
                // 手动输入模式：扫码按钮换成创建按钮，点击后才调接口
                <Button
                  block color="primary" size="large"
                  loading={creating} disabled={!scanCode.trim() || creating}
                  onClick={() => handleCreateBatch()}
                >
                  创建批次并进入AI核验
                </Button>
              ) : (
                <Button block color="primary" fill="outline" size="large" onClick={() => setScanning(true)}>
                  打开扫一扫
                </Button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="detect-page__footer">
        {/* 底部确认按钮已屏蔽：扫码成功直接调接口；手动输入时由卡片内按钮提交 */}
        <SafeArea position="bottom" />
      </footer>

      {/* 扫一扫：识别成功后直接调创建批次接口，无需再手动点击确认 */}
      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onResult={(text) => {
          setScanCode(text)
          setScanning(false)
          Toast.show({ icon: 'success', content: '已识别任务单号，正在创建批次…' })
          // 自动提交失败时（如未建组/需选组）留在本页，卡片按钮已切换为「创建批次」可直接重试
          setManual(true)
          handleCreateBatch(text)
        }}
      />
    </div>
  )
}
