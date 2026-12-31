import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Alert, Button, Card, Checkbox, Col, Empty, Form, Input, Modal, Popconfirm, Row, Select, Space,
  Spin, Table, Tag, Tooltip, Typography, Upload, message,
} from 'antd'
import {
  ArrowLeftOutlined, ArrowRightOutlined, CopyOutlined, DeleteOutlined, EditOutlined, ExclamationCircleOutlined,
  PlusOutlined, ReloadOutlined, SaveOutlined, SearchOutlined, UploadOutlined,
} from '@ant-design/icons'
import {
  CARRIERS, createGroup, deleteGroup, errMsg, fetchKingdeeImages, getAppearanceHints, getGroup, getMaterialFields,
  listGroups, saveAppearanceHints, saveGroupRows, updateGroup, uploadAppearanceHint,
} from '../api'
import { useAuth } from '../auth'

interface MatField {
  id: number
  carrier_type: string
  field_label: string
  match_type: string
  is_list: boolean
  source: string
}

interface GroupItem {
  id: number
  name: string
  remark?: string
  row_count: number
  batch_count: number
  updated_at?: string
}

type RowCells = Record<string, number | null>

/** 外观提示非必填载体：包装盒正面（box_front）未配置不阻断保存 */
const OPTIONAL_HINT_CODES = new Set(['box_front'])

const EMPTY_ROW: RowCells = {
  seal_sticker: null, aluminum_foil: null, box: null, task_order: null, vendor_code: null,
}

export default function Groups() {
  const { can } = useAuth()
  const loc = useLocation()
  const writable = can('config:manage')
  const [groups, setGroups] = useState<GroupItem[]>([])
  const [fields, setFields] = useState<Record<string, MatField[]>>({})
  const [groupId, setGroupId] = useState<number | null>(null)
  // 右侧配置步骤：比对关系配置 → 物料外观提示（外观提示不再卡住下一步）
  const [step, setStep] = useState<'rows' | 'hints'>('rows')
  const [rows, setRows] = useState<RowCells[]>([])
  const [loading, setLoading] = useState(false)
  // 首次进入 / 刷新核对组列表时的 loading：列表未回来前不闪「暂无核对组」空态
  const [listLoading, setListLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // orderNo：从工作台「去建组」带入的任务单号，建组成功后同步拉取金蝶包装图
  const [metaModal, setMetaModal] = useState<{ mode: 'create' | 'edit'; id?: number; orderNo?: string } | null>(null)
  // 建组弹窗「确定」提交中（含金蝶取图同步等待），驱动 confirmLoading
  const [metaSubmitting, setMetaSubmitting] = useState(false)
  const [metaForm] = Form.useForm()
  // 正在复制的核对组 id（按钮 loading 用）
  const [copyingId, setCopyingId] = useState<number | null>(null)
  // 从工作台「该品牌花色未建组 → 去建组」进入时，新建组自动复制默认核对组的配置（比对关系 + 外观提示）
  const [copyDefault, setCopyDefault] = useState(false)
  // 金蝶任务单号（从工作台带入）：点「下一步」保存比对关系时带上，后端据此同步自动生成外观提示
  const [kingdeeOrder, setKingdeeOrder] = useState<string | undefined>()
  // 「下一步」保存并自动生成外观提示中（后端同步生成较慢），驱动右侧区域 loading 遮罩
  const [hintGenerating, setHintGenerating] = useState(false)

  // 物料外观提示（AI 识别区分物料用）：可配置载体清单 + 当前描述 + 生成/编辑态
  const [hintCarriers, setHintCarriers] = useState<{ code: string; name: string }[]>([])
  const [hints, setHints] = useState<Record<string, string>>({})
  // 外观提示草稿：上传照片生成 / 编辑 / 清除只改本地，点「保存」才随比对关系一起写库，
  // 保证未保存完成前服务端核对组数据不被更新；null 表示无改动
  const [hintDraft, setHintDraft] = useState<Record<string, string> | null>(null)
  // 各载体 AI 生成中状态：上传照片后立即调生成接口，返回的描述回填到页面
  const [generatingHints, setGeneratingHints] = useState<Record<string, boolean>>({})
  const [editHint, setEditHint] = useState<{ code: string; name: string; value: string } | null>(null)
  const [editHintSaving, setEditHintSaving] = useState(false)
  // 核对组名称搜索（仅筛选左侧列表展示，不影响选中/默认模板逻辑）
  const [groupKeyword, setGroupKeyword] = useState('')
  // 切换核对组时丢弃过期响应，避免 A 组结果刷进 B 组
  const loadSeq = useRef(0)

  /** pickFirst：忽略当前选中，强制默认选中列表第一条（删除后使用） */
  const loadGroups = async (selectId?: number, pickFirst = false) => {
    setListLoading(true)
    try {
      const data = await listGroups()
      setGroups(data.items)
      const target = pickFirst ? data.items[0]?.id : selectId ?? groupId ?? data.items[0]?.id
      if (target) {
        setGroupId(target)
        loadGroup(target)
      } else {
        setGroupId(null)
        setRows([])
      }
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setListLoading(false)
    }
  }

  const loadGroup = async (id: number) => {
    const seq = ++loadSeq.current
    // 切换 / 重新加载核对组时回到比对关系配置步骤
    setStep('rows')
    setLoading(true)
    try {
      const g = await getGroup(id)
      // 外观提示加载失败不阻塞比对关系展示
      let hintData: any = null
      try {
        hintData = await getAppearanceHints(id)
      } catch (e) {
        message.error(errMsg(e))
      }
      if (seq !== loadSeq.current) return
      const mapped: RowCells[] = (g.rows || []).map((r: any) => {
        const cells: RowCells = { ...EMPTY_ROW }
        for (const c of CARRIERS) {
          const meta = r.cells?.[c.code]
          if (meta) cells[c.code] = meta.field_id
        }
        return cells
      })
      setRows(mapped.length ? mapped : [{ ...EMPTY_ROW }])
      setHintCarriers(hintData?.carriers || [])
      setHints(hintData?.appearance_hints || {})
      // 重新加载后丢弃未保存草稿，展示服务端最新数据
      setHintDraft(null)
      setGeneratingHints({})
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }

  useEffect(() => {
    getMaterialFields().then((d) => setFields(d.fields)).catch((e) => message.error(errMsg(e)))
    loadGroups()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fieldOptions = useMemo(() => {
    const m: Record<string, { value: number; label: string }[]> = {}
    for (const c of CARRIERS) {
      m[c.code] = (fields[c.code] || []).map((f) => ({
        value: f.id,
        label: f.is_list ? `${f.field_label}（多值列）` : f.field_label,
      }))
    }
    return m
  }, [fields])

  // 同一物料列中，已被其他行选用的字段：下拉中过滤掉（一个字段只能参与一行比对）
  const usedFieldsByCarrier = useMemo(() => {
    const m: Record<string, Set<number>> = {}
    for (const c of CARRIERS) {
      const s = new Set<number>()
      for (const r of rows) {
        const v = r[c.code]
        if (v) s.add(v as number)
      }
      m[c.code] = s
    }
    return m
  }, [rows])

  // 界面展示用外观提示：服务端数据 + 本地草稿（未保存的改动）
  const hintView = useMemo(() => ({ ...hints, ...(hintDraft || {}) }), [hints, hintDraft])
  // 是否已配置：有非空描述文本即视为已配置（上传照片后已立即生成并回填）
  const hintConfigured = (code: string) => !!(hintView[code] || '').trim()

  // 物料外观提示必填项（box_front 除外）：任一必填载体未配置时，禁止保存核对组（与保存按钮联动）
  const missingHints = useMemo(
    () => hintCarriers.filter((c) => !OPTIONAL_HINT_CODES.has(c.code) && !hintConfigured(c.code)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hintCarriers, hintView],
  )

  const setCell = (idx: number, carrier: string, val: number | null) => {
    setRows((rs) => rs.map((r, i) => (i === idx ? { ...r, [carrier]: val } : r)))
  }
  const addRow = () => setRows((rs) => [...rs, { ...EMPTY_ROW }])
  const delRow = (idx: number) => setRows((rs) => rs.filter((_, i) => i !== idx))

  /** 校验比对关系并生成保存 payload；失败时提示并返回 null */
  const buildRowsPayload = (): Record<string, number>[] | null => {
    const payload = rows
      .map((r) => {
        const o: Record<string, number> = {}
        for (const c of CARRIERS) {
          if (r[c.code]) o[c.code] = r[c.code] as number
        }
        return o
      })
      .filter((o) => Object.keys(o).length > 0)
    const bad = payload.findIndex((o) => Object.keys(o).length === 1)
    if (bad >= 0) {
      message.error(`第 ${bad + 1} 行只选了 1 个物料字段，一行至少需要 2 个物料才能比对`)
      return null
    }
    if (!payload.length) {
      message.error('请至少配置一行比对关系')
      return null
    }
    return payload
  }

  /** 下一步：校验比对关系；带金蝶单号时保存行并同步触发生成外观提示，否则仅进入下一步（与以前一致） */
  const goNext = async () => {
    if (!groupId) return
    const payload = buildRowsPayload()
    if (!payload) return
    // 无金蝶单号：行为与以前完全一致，仅进入外观提示步骤，写库留给「保存」按钮
    if (!kingdeeOrder) {
      setStep('hints')
      return
    }
    // 有单号：先进入外观提示步骤，再在该页 loading；PUT /rows 带 kingdee_order_no，
    // 后端取完图并生成好提示才返回（较慢，不设超时），成功后把提示回填到本页
    setStep('hints')
    setHintGenerating(true)
    try {
      const res = await saveGroupRows(groupId, payload, kingdeeOrder)
      applyHintsResult(res)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setHintGenerating(false)
    }
  }

  /** 按同步响应里的 hints_status 最终态提示，并把生成好的 appearance_hints 回填到外观提示页面 */
  const applyHintsResult = (res: any) => {
    const status = res?.hints_status
    if (res?.appearance_hints && Object.keys(res.appearance_hints).length) {
      setHints((prev) => ({ ...prev, ...res.appearance_hints }))
      setHintDraft(null)
    }
    if (status === 'ready') {
      message.success('外观提示词已自动生成')
    } else if (status === 'partial') {
      message.warning(`外观提示部分生成，缺失的物料请手动补充${res?.hints_error ? `：${res.hints_error}` : ''}`)
    } else if (status === 'failed') {
      message.error(`外观提示自动生成失败，请手动上传${res?.hints_error ? `：${res.hints_error}` : ''}`)
    } else {
      // null：没触发自动生成（没带单号 / 图未就绪 / 直连模式），走手动上传老流程
      message.info('未触发自动生成，请手动上传物料外观提示')
    }
  }

  /** 保存（外观提示步骤）：外观提示为必填，全部完成后才更新核对组数据 */
  const doSave = async () => {
    if (!groupId) return
    if (missingHints.length) {
      message.error(`请先配置物料外观提示（必填）：${missingHints.map((c) => c.name).join('、')}`)
      return
    }
    const payload = buildRowsPayload()
    if (!payload) return
    setSaving(true)
    try {
      // 外观提示在此刻才写库：把三个载体的描述文本一次性 JSON 提交（PUT /appearance-hints）；
      // 未点「保存」前服务端核对组数据保持不变
      const hintsPayload: Record<string, string> = {}
      for (const c of hintCarriers) hintsPayload[c.code] = (hintView[c.code] || '').trim()
      await saveAppearanceHints(groupId, hintsPayload)
      await saveGroupRows(groupId, payload)
      message.success(`核对组已保存（${payload.length} 行比对关系 + 物料外观提示）`)
      setHintDraft(null)
      setGeneratingHints({})
      setStep('rows')
      loadGroups(groupId)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setSaving(false)
    }
  }

  // 默认模板组：优先取名称含「默认」的核对组，否则取列表第一个
  const defaultTemplate = useMemo(
    () => groups.find((g) => g.name.includes('默认')) ?? groups[0],
    [groups],
  )

  const filteredGroups = useMemo(() => {
    const kw = groupKeyword.trim()
    return kw ? groups.filter((g) => g.name.includes(kw)) : groups
  }, [groups, groupKeyword])

  const openMeta = (mode: 'create' | 'edit', g?: GroupItem, prefillName?: string, withDefaultCopy = false, orderNo?: string) => {
    setMetaModal({ mode, id: g?.id, orderNo })
    setCopyDefault(mode === 'create' && withDefaultCopy)
    metaForm.resetFields()
    if (mode === 'edit' && g) metaForm.setFieldsValue({ name: g.name, remark: g.remark })
    if (mode === 'create' && prefillName) metaForm.setFieldsValue({ name: prefillName })
  }

  // 从工作台「该品牌花色未建组 → 去建组」跳转（?new=建议组名&order=任务单号）时预填建组弹窗，
  // 并默认勾选「复制默认核对组配置」：仅复制比对关系，物料外观提示不复制（每个新组需重新上传）
  useEffect(() => {
    const sp = new URLSearchParams(loc.search)
    const suggested = sp.get('new')
    const order = sp.get('order') || undefined
    if (order) setKingdeeOrder(order)
    if (suggested || order) openMeta('create', undefined, suggested || undefined, true, order)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * 把源核对组的比对关系复制到新组；返回 { rowCount }。
   * 物料外观提示一律不复制：外观与具体品牌花色绑定，每个新建 / 复制的核对组都需重新上传。
   */
  const copyConfigTo = async (srcId: number, newGroupId: number) => {
    const src = await getGroup(srcId)
    // 行配置：cells 中各载体的 field_id 直接映射为新组的行 payload
    const payload = (src.rows || [])
      .map((r: any) => {
        const o: Record<string, number> = {}
        for (const c of CARRIERS) {
          const fid = r.cells?.[c.code]?.field_id
          if (fid) o[c.code] = fid
        }
        return o
      })
      .filter((o: Record<string, number>) => Object.keys(o).length > 0)
    if (payload.length) await saveGroupRows(newGroupId, payload)
    return { rowCount: payload.length }
  }

  /**
   * 建组后同步拉取金蝶包装图（POST /api/kingdee/images，后端取完才回，可能较慢）。
   * 按返回 status 给不同提示，均不阻断建组流程；失败/直连模式回退手动上传老流程。
   */
  const applyKingdeeImages = async (orderNo: string) => {
    try {
      const res = await fetchKingdeeImages(orderNo)
      switch (res?.status) {
        case 'ready':
          message.success(`金蝶包装图已全部获取（${res.got}/${res.expected}）`)
          break
        case 'partial':
          message.warning(`金蝶包装图部分获取（${res.got}/${res.expected}），缺失的物料请手动上传${res.error ? `：${res.error}` : ''}`)
          break
        case 'failed':
          message.error('金蝶包装图获取失败，请手动上传')
          break
        default:
          // disabled（金蝶直连模式未接 MCP）等：不自动取图，直接走手动上传老流程
          break
      }
    } catch (e) {
      message.error('金蝶包装图获取失败，请手动上传')
    }
  }

  const submitMeta = async () => {
    const v = await metaForm.validateFields()
    setMetaSubmitting(true)
    try {
      if (metaModal?.mode === 'create') {
        const g = await createGroup({ name: v.name, remark: v.remark })
        // 勾选复制默认配置：以默认核对组为模板预置比对关系，物料外观提示需在新组重新上传
        const template = copyDefault ? defaultTemplate : undefined
        if (template && template.id !== g.id) {
          const { rowCount } = await copyConfigTo(template.id, g.id)
          message.success(
            `核对组已创建（已按「${template.name}」预置 ${rowCount} 行比对关系，物料外观请重新上传）`
          )
        } else {
          message.success('核对组已创建')
        }
        // 工作台带入任务单号：建组成功后同步取金蝶包装图（确定按钮 loading 持续到接口返回）
        if (metaModal.orderNo) {
          setKingdeeOrder(metaModal.orderNo)
          await applyKingdeeImages(metaModal.orderNo)
        }
        setMetaModal(null)
        loadGroups(g.id)
      } else if (metaModal?.id) {
        await updateGroup(metaModal.id, v)
        message.success('核对组已更新')
        setMetaModal(null)
        loadGroups(metaModal.id)
      }
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setMetaSubmitting(false)
    }
  }

  const doDelete = async (g: GroupItem) => {
    try {
      await deleteGroup(g.id)
      message.success('核对组已删除')
      // 删除后无论原选中项是谁，都默认选中第一条（闭包里的 groupId 可能指向已删组，不能复用）
      loadGroups(undefined, true)
    } catch (e) {
      message.error(errMsg(e))
    }
  }

  /** 复制核对组：新组名称为「原名称 + 副本」，同步复制比对关系配置（行内各物料字段映射），物料外观不复制 */
  const doCopy = async (g: GroupItem) => {
    setCopyingId(g.id)
    try {
      const created = await createGroup({ name: `${g.name}副本`, remark: g.remark })
      const { rowCount } = await copyConfigTo(g.id, created.id)
      message.success(
        `已复制为「${created.name}」（${rowCount} 行比对关系，物料外观请重新上传）`
      )
      loadGroups(created.id)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setCopyingId(null)
    }
  }

  /** 选择物料照片：立即调 AI 生成接口，把返回的外观描述回填到页面（仅本地草稿，点「保存」才写库） */
  const pickHintFile = async (carrier: { code: string; name: string }, file: File) => {
    if (!groupId) return
    setGeneratingHints((prev) => ({ ...prev, [carrier.code]: true }))
    try {
      const res: any = await uploadAppearanceHint(groupId, carrier.code, file)
      // 生成接口只返回描述文本（不入库）：兼容纯字符串或多种返回字段名
      const text = typeof res === 'string'
        ? res.trim()
        : String(
            res?.appearance_hint ?? res?.hint ?? res?.description ?? res?.text ??
            res?.appearance_hints?.[carrier.code] ?? res?.data ?? '',
          ).trim()
      if (!text) {
        message.error(`「${carrier.name}」外观描述生成失败，请重试或手动编辑`)
        return
      }
      // 回填到本地草稿：页面立即展示，点「保存」时才随比对关系一起写库
      setHintDraft((prev) => ({ ...(prev ?? hints), [carrier.code]: text }))
      message.success(`已生成「${carrier.name}」外观描述，点击「保存」后写入核对组`)
    } catch (e) {
      message.error(errMsg(e))
    } finally {
      setGeneratingHints((prev) => ({ ...prev, [carrier.code]: false }))
    }
  }

  /** 编辑 / 清空（空串 = 未配置）：只改本地草稿，保存时才写库 */
  const submitHintEdit = async () => {
    if (!editHint || !groupId) return
    const text = editHint.value.trim()
    setEditHintSaving(true)
    setHintDraft((prev) => ({ ...(prev ?? hints), [editHint.code]: text }))
    message.success(text ? '外观描述已更新，点击「保存」后才会更新核对组数据' : '已清除，需重新配置并点击「保存」')
    setEditHint(null)
    setEditHintSaving(false)
  }

  /** 清除某载体外观配置（置为未配置）：只改本地草稿，保存时才写库 */
  const doClearHint = (carrier: { code: string; name: string }) => {
    if (!groupId) return
    setHintDraft((prev) => ({ ...(prev ?? hints), [carrier.code]: '' }))
    message.success(`已清除「${carrier.name}」的外观描述，需重新配置并点击「保存」`)
  }

  const current = groups.find((g) => g.id === groupId)

  const columns = [
    {
      title: '序号', width: 64, align: 'center' as const,
      render: (_: any, __: any, idx: number) => idx + 1,
    },
    ...CARRIERS.map((c) => ({
      title: c.name,
      dataIndex: c.code,
      render: (_: any, __: any, idx: number) => {
        const currentVal = rows[idx]?.[c.code] ?? null
        const used = usedFieldsByCarrier[c.code]
        const options = (fieldOptions[c.code] || []).filter(
          (o) => o.value === currentVal || !used?.has(o.value),
        )
        return (
          <Select
            style={{ width: '100%' }}
            size="small"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder={options.length ? '选择字段' : '该物料字段已全部配置'}
            disabled={!writable}
            value={currentVal}
            options={options}
            onChange={(v) => setCell(idx, c.code, v ?? null)}
          />
        )
      },
    })),
    {
      title: '操作', width: 70, align: 'center' as const,
      render: (_: any, __: any, idx: number) => writable && (
        <Popconfirm title="删除该行？" onConfirm={() => delRow(idx)}>
          <Button size="small" type="text" danger icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ]

  return (
    <>
      <div style={{ color: '#ff4d4f', fontSize: 13, marginBottom: 12 }}>
        <ExclamationCircleOutlined style={{ marginRight: 6 }} />
        填写完对比关系后点击下一步填写外观物料提示。
      </div>
      {/* 两栏占满视口剩余高度（Header 64 + Content 上下 margin 32 + 顶部提示约 34），左右各自内部滚动 */}
      <Row gutter={16} style={{ height: 'calc(100vh - 132px)' }}>
      <Col span={7} xl={6} style={{ height: '100%' }}>
        <Card
          title="数据核对组"
          extra={writable && <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => openMeta('create')}>新建</Button>}
          style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          styles={{ body: { padding: 8, flex: 1, minHeight: 0, overflowY: 'auto' } }}
        >
          <Spin spinning={listLoading}>
          <Space direction="vertical" style={{ width: '100%', minHeight: listLoading ? 160 : undefined }}>
            {groups.length > 0 && (
              <Input
                allowClear
                size="small"
                placeholder="搜索核对组名称"
                prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
                value={groupKeyword}
                onChange={(e) => setGroupKeyword(e.target.value)}
              />
            )}
            {groups.length === 0 && !listLoading && <Empty description="暂无核对组" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
            {groups.length > 0 && filteredGroups.length === 0 && (
              <Empty description={`无匹配「${groupKeyword}」的核对组`} image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
            {filteredGroups.map((g) => (
              <Card
                key={g.id}
                size="small"
                hoverable
                onClick={() => { setGroupId(g.id); setKingdeeOrder(undefined); loadGroup(g.id) }}
                style={{
                  borderColor: g.id === groupId ? '#1677ff' : undefined,
                  background: g.id === groupId ? '#e6f4ff' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{g.name}</div>
                    <Space size={4} style={{ fontSize: 12, color: '#999' }}>
                      <Tag style={{ marginInlineEnd: 0 }}>{g.row_count} 行</Tag>
                      <Tag color="blue" style={{ marginInlineEnd: 0 }}>{g.batch_count} 批次</Tag>
                    </Space>
                  </div>
                  {writable && (
                    <Space size={0} onClick={(e) => e.stopPropagation()}>
                      <Button size="small" type="text" icon={<EditOutlined />} onClick={() => openMeta('edit', g)} />
                      <Button
                        size="small" type="text" icon={<CopyOutlined />}
                        loading={copyingId === g.id}
                        title="复制该核对组（含比对关系配置）"
                        onClick={() => doCopy(g)}
                      />
                      <Popconfirm title="删除该核对组？" okText="确认" cancelText="取消" onConfirm={() => doDelete(g)}>
                        <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </Space>
                  )}
                </div>
              </Card>
            ))}
          </Space>
          </Spin>
        </Card>
      </Col>
      <Col span={17} xl={18} style={{ height: '100%', position: 'relative' }}>
        {hintGenerating && (
          <div
            style={{
              position: 'absolute', inset: 0, zIndex: 10, background: 'rgba(255,255,255,0.75)',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12,
            }}
          >
            <Spin size="large" />
            <div style={{ color: '#1677ff' }}>外观提示词生成中，请稍候…</div>
          </div>
        )}
        {step === 'rows' ? (
        <Card
          title={current ? `比对关系配置 - ${current.name}` : '比对关系配置'}
          style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          styles={{ body: { flex: 1, minHeight: 0, overflowY: 'auto' } }}
          extra={
            <Space>
              <Button icon={<ReloadOutlined />} onClick={() => groupId && loadGroup(groupId)}>重置</Button>
              {writable && (
                <Button type="primary" icon={<ArrowRightOutlined />} onClick={goNext} disabled={!groupId || hintGenerating} loading={hintGenerating}>
                  下一步
                </Button>
              )}
            </Space>
          }
        >
          {!groupId ? (
            listLoading ? (
              <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
            ) : (
              <Empty description="请选择或新建一个数据核对组" />
            )
          ) : (
            <>
              {/* 比对关系说明条已隐藏
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="以「行」为单位配置跨物料比对关系"
                description="每行选择需要互相比对的字段：AI 核验时同一行中各物料的字段值必须一致（数值/日期/包含按字段匹配方式归一化）；留空的物料列不参与该行比对。例：第1行 封口贴·系列名称 = 铝箔·Name = 任务单·图案名称 = 厂商代码·系列/图案名称。带「多值列」的字段（任务单生产批号列、厂商代码GTIN列）按成员包含判定：其他物料的值存在于该列即可。同一物料列中的字段只能出现在一行中，已被其他行选用的字段会自动从下拉选项里过滤掉。"
              />
              */}
              <Table
                rowKey={(_, idx) => String(idx)}
                size="small"
                loading={loading}
                columns={columns as any}
                dataSource={rows}
                pagination={false}
                scroll={{ x: 900 }}
                bordered
                footer={() => writable && (
                  <Button block type="dashed" icon={<PlusOutlined />} onClick={addRow}>添加一行</Button>
                )}
              />
            </>
          )}
        </Card>
        ) : (
        <Card
          title={<span><span style={{ color: '#ff4d4f', marginRight: 4 }}>*</span>{current ? `物料外观提示 - ${current.name}` : '物料外观提示'}</span>}
          style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
          styles={{ body: { flex: 1, minHeight: 0, overflowY: 'auto' } }}
          extra={
            <Space>
              {(hintDraft || Object.values(generatingHints).some(Boolean)) && (
                <Tag color="orange" style={{ marginInlineEnd: 0 }}>有未保存改动</Tag>
              )}
              <Button icon={<ArrowLeftOutlined />} onClick={() => setStep('rows')}>上一步</Button>
              {writable && (
                <Tooltip
                  title={
                    missingHints.length
                      ? `必填项未完成：请先配置物料外观提示（${missingHints.map((c) => c.name).join('、')}）`
                      : undefined
                  }
                >
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    loading={saving}
                    onClick={doSave}
                    disabled={!groupId || missingHints.length > 0 || Object.values(generatingHints).some(Boolean)}
                  >
                    保存
                  </Button>
                </Tooltip>
              )}
            </Space>
          }
        >
          <Alert
            type="info" showIcon style={{ marginBottom: 12 }}
            message="物料外观提示为必填项"
            description="用于 AI 识别时区分物料；上传照片后立即进行 AI 生成并把描述回填到页面（可再手动编辑），除「包装盒正面」为选填外其余载体均为必填；点击「保存」时才与文本描述、比对关系一起写库，未保存完成前不会更新服务端核对组数据。"
          />
          {!groupId ? (
            <Empty description="请先选择数据核对组" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            <Table
              rowKey="code"
              size="small"
              loading={loading}
              pagination={false}
              bordered
              dataSource={hintCarriers}
              columns={[
                { title: '物料', dataIndex: 'name', width: 110 },
                {
                  title: '当前描述',
                  render: (_: any, c: { code: string }) =>
                    generatingHints[c.code] ? (
                      <Tag color="processing">AI 生成中，请稍候…</Tag>
                    ) : hintView[c.code] ? (
                      <Typography.Paragraph style={{ margin: 0 }} ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}>
                        {hintView[c.code]}
                      </Typography.Paragraph>
                    ) : (
                      <Tag color={OPTIONAL_HINT_CODES.has(c.code) ? 'warning' : 'error'}>
                        {OPTIONAL_HINT_CODES.has(c.code) ? '未配置（选填）' : '未配置（必填）'}
                      </Tag>
                    ),
                },
                ...(writable
                  ? [
                      {
                        title: '操作',
                        width: 280,
                        render: (_: any, c: { code: string; name: string }) => (
                          <Space size={4} wrap>
                            <Upload
                              accept=".jpg,.jpeg,.png,.bmp,.webp"
                              showUploadList={false}
                              beforeUpload={(file) => {
                                if (!/^image\/(jpeg|png|bmp|webp)$/.test(file.type)) {
                                  message.error('仅支持 jpg/jpeg/png/bmp/webp 图片')
                                  return false
                                }
                                if (file.size > 10 * 1024 * 1024) {
                                  message.error('图片不能超过 10MB')
                                  return false
                                }
                                pickHintFile(c, file)
                                return false
                              }}
                            >
                              <Button size="small" icon={<UploadOutlined />} loading={generatingHints[c.code]}>
                                {hintView[c.code] ? '重新生成' : '上传照片生成'}
                              </Button>
                            </Upload>
                            {hintView[c.code] && !generatingHints[c.code] && (
                              <Button
                                size="small"
                                icon={<EditOutlined />}
                                onClick={() => setEditHint({ code: c.code, name: c.name, value: hintView[c.code] })}
                              >
                                编辑
                              </Button>
                            )}
                            {hintView[c.code] && (
                              <Popconfirm title={`清除「${c.name}」的外观配置？清除后需重新配置才能保存`} onConfirm={() => doClearHint(c)}>
                                <Button size="small" danger icon={<DeleteOutlined />}>清除</Button>
                              </Popconfirm>
                            )}
                          </Space>
                        ),
                      },
                    ]
                  : []),
              ] as any}
            />
          )}
        </Card>
        )}
      </Col>

      <Modal
        title={metaModal?.mode === 'create' ? '新建数据核对组' : '编辑核对组'}
        open={!!metaModal}
        onOk={submitMeta}
        onCancel={() => setMetaModal(null)}
        confirmLoading={metaSubmitting}
        okText="确定"
        cancelText="取消"
        maskClosable={false}
        destroyOnClose
      >
        <Form form={metaForm} layout="vertical" style={{ marginTop: 12 }}>
          <Form.Item name="name" label="核对组名称" rules={[{ required: true, message: '请输入名称' }]}>
            <Input placeholder="例如：隐形眼镜外包装核对组" />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input.TextArea rows={2} placeholder="适用产品/系列说明（选填）" />
          </Form.Item>
          {metaModal?.mode === 'create' && defaultTemplate && (
            <Checkbox
              checked={copyDefault}
              onChange={(e) => setCopyDefault(e.target.checked)}
            >
              复制「{defaultTemplate.name}」的比对关系（推荐：新建内容与默认核对组保持一致，物料外观需重新上传，创建后可再调整）
            </Checkbox>
          )}
        </Form>
      </Modal>

      <Modal
        title={editHint ? `编辑外观描述 - ${editHint.name}` : ''}
        open={!!editHint}
        onOk={submitHintEdit}
        onCancel={() => setEditHint(null)}
        confirmLoading={editHintSaving}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Input.TextArea
          rows={6}
          maxLength={500}
          showCount
          value={editHint?.value}
          onChange={(e) => setEditHint((p) => (p ? { ...p, value: e.target.value } : p))}
          placeholder={`描述该物料的外观特征（颜色、形状、印刷内容等）；${editHint && OPTIONAL_HINT_CODES.has(editHint.code) ? '该项为选填' : '该项为必填'}，清空后保存将视为未配置${editHint && OPTIONAL_HINT_CODES.has(editHint.code) ? '' : '，需重新配置后才能保存'}`}
        />
      </Modal>

      </Row>
    </>
  )
}
