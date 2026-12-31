import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Button, Checkbox, Dialog, Input, Popup, SafeArea, SearchBar, SpinLoading, TextArea, Toast
} from 'antd-mobile'
import {
  CARRIERS, checkCanManage, createGroup, deleteGroupApi, fetchAppearanceHints, fetchGroupDetail,
  fetchGroups, fetchKingdeeImages, fetchMaterialFields, generateAppearanceHint,
  saveAppearanceHintsApi, saveGroupRowsApi, updateGroup
} from '@/api/groups'
import type { CoreGroup, MatField } from '@/api/groups'
import { isCanceled, pickFile } from '@/utils/wework'
import { validateFile } from '@/utils/image'
import './groupManage.css'

type RowCells = Record<string, number | null>
const EMPTY_ROW: RowCells = Object.fromEntries(CARRIERS.map((c) => [c.code, null]))

type Step = 'rows' | 'hints'
type MetaDraft = { mode: 'create' | 'edit'; id?: number; name: string; remark: string; copyDefault: boolean; orderNo?: string }

/** 外观提示非必填载体：包装盒正面（box_front）未配置不阻断保存（与 PC 端一致） */
const OPTIONAL_HINT_CODES = new Set(['box_front'])

/**
 * 移动端「数据核对组」管理页（整合 PC 端 Groups 功能，按移动端交互整改）：
 * - 列表视图：核对组卡片 + 新建 / 编辑 / 复制 / 删除
 * - 配置视图：两步（比对关系 → 外观提示），行编辑用卡片 + 底部选项弹层替代 PC 表格
 * 保存语义与 PC 端一致：外观提示全部配置后才允许保存，保存时行配置 + 提示一次性写库。
 */
export default function GroupManage() {
  const navigate = useNavigate()
  const loc = useLocation()
  const [view, setView] = useState<'list' | 'config'>('list')
  const [groups, setGroups] = useState<CoreGroup[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [writable, setWritable] = useState(false)
  // 名称搜索（仅筛选列表展示）
  const [keyword, setKeyword] = useState('')

  // 新建 / 编辑基础信息弹层
  const [meta, setMeta] = useState<MetaDraft | null>(null)
  const [metaSaving, setMetaSaving] = useState(false)
  const [copyingId, setCopyingId] = useState<number | null>(null)

  // 配置视图状态
  const [groupId, setGroupId] = useState<number | null>(null)
  const [step, setStep] = useState<Step>('rows')
  const [fields, setFields] = useState<Record<string, MatField[]>>({})
  const [rows, setRows] = useState<RowCells[]>([{ ...EMPTY_ROW }])
  const [hintCarriers, setHintCarriers] = useState<{ code: string; name: string }[]>([])
  const [hints, setHints] = useState<Record<string, string>>({})
  const [hintDraft, setHintDraft] = useState<Record<string, string> | null>(null)
  const [generatingHints, setGeneratingHints] = useState<Record<string, boolean>>({})
  const [configLoading, setConfigLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  // 金蝶任务单号（从扫一扫「去建组」带入）：点「下一步」保存比对关系时带上，后端同步自动生成外观提示
  const [kingdeeOrder, setKingdeeOrder] = useState<string | undefined>()
  // 「下一步」保存并自动生成外观提示中（后端同步生成较慢），驱动配置区 loading 遮罩
  const [hintGenerating, setHintGenerating] = useState(false)
  // 字段选择弹层：当前编辑的行 / 载体
  const [picker, setPicker] = useState<{ rowIdx: number; carrier: string } | null>(null)
  const [pickerKeyword, setPickerKeyword] = useState('')
  // 外观描述编辑弹层
  const [hintEdit, setHintEdit] = useState<{ code: string; name: string; value: string } | null>(null)
  const loadSeq = useRef(0)

  const loadGroups = async (selectId?: number) => {
    try {
      const items = await fetchGroups()
      setGroups(items)
      if (selectId) {
        setGroupId(selectId)
        loadConfig(selectId)
      }
    } catch {
      Toast.show({ icon: 'fail', content: '核对组加载失败' })
    } finally {
      setListLoading(false)
    }
  }

  useEffect(() => {
    loadGroups()
    fetchMaterialFields().then(setFields).catch(() => {})
    checkCanManage().then(setWritable).catch(() => setWritable(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 从扫一扫「该品牌花色未建组 → 去建组」跳转（?new=建议组名&order=任务单号）时，
  // 自动打开新建弹层并预填组名，默认勾选「复制默认核对组配置」；
  // 仅复制比对关系，物料外观提示不复制（由金蝶单号自动生成或每个新组重新上传）
  const prefillOpened = useRef(false)
  useEffect(() => {
    if (prefillOpened.current) return
    const sp = new URLSearchParams(loc.search)
    const suggested = sp.get('new')
    const order = sp.get('order') || undefined
    if (suggested || order) {
      prefillOpened.current = true
      if (order) setKingdeeOrder(order)
      setMeta({ mode: 'create', name: suggested || '', remark: '', copyDefault: true, orderNo: order })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.search])

  const loadConfig = async (id: number) => {
    const seq = ++loadSeq.current
    setStep('rows')
    setConfigLoading(true)
    try {
      const [g, hintData] = await Promise.all([
        fetchGroupDetail(id),
        fetchAppearanceHints(id).catch(() => ({ carriers: [], appearance_hints: {} }))
      ])
      if (seq !== loadSeq.current) return
      const mapped: RowCells[] = (g.rows || []).map((r) => {
        const cells: RowCells = { ...EMPTY_ROW }
        for (const c of CARRIERS) {
          const fid = r.cells?.[c.code]?.field_id
          if (fid) cells[c.code] = fid
        }
        return cells
      })
      setRows(mapped.length ? mapped : [{ ...EMPTY_ROW }])
      setHintCarriers(hintData.carriers)
      setHints(hintData.appearance_hints)
      setHintDraft(null)
      setGeneratingHints({})
      setView('config')
    } catch {
      Toast.show({ icon: 'fail', content: '核对组详情加载失败' })
    } finally {
      if (seq === loadSeq.current) setConfigLoading(false)
    }
  }

  // ---------------- 派生数据 ----------------

  const fieldById = useMemo(() => {
    const m = new Map<number, MatField>()
    for (const list of Object.values(fields)) for (const f of list) m.set(f.id, f)
    return m
  }, [fields])

  const fieldLabel = (id: number | null) =>
    (id && fieldById.get(id)?.field_label) || ''

  // 同一物料列中已被其他行选用的字段：选项中过滤（一个字段只能参与一行）
  const usedFieldsByCarrier = useMemo(() => {
    const m: Record<string, Set<number>> = {}
    for (const c of CARRIERS) {
      const s = new Set<number>()
      for (const r of rows) {
        const v = r[c.code]
        if (v) s.add(v)
      }
      m[c.code] = s
    }
    return m
  }, [rows])

  const hintView = useMemo(() => ({ ...hints, ...(hintDraft || {}) }), [hints, hintDraft])
  const hintConfigured = (code: string) => !!(hintView[code] || '').trim()
  // 必填校验排除选填载体（box_front）
  const missingHints = useMemo(
    () => hintCarriers.filter((c) => !OPTIONAL_HINT_CODES.has(c.code) && !hintConfigured(c.code)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hintCarriers, hintView],
  )
  const generating = Object.values(generatingHints).some(Boolean)

  // 默认模板组：名称含「默认」优先，否则列表第一个
  const defaultTemplate = useMemo(
    () => groups.find((g) => g.name.includes('默认')) ?? groups[0],
    [groups],
  )

  const filteredGroups = useMemo(() => {
    const kw = keyword.trim()
    return kw ? groups.filter((g) => g.name.includes(kw)) : groups
  }, [groups, keyword])

  // ---------------- 行编辑 ----------------

  const setCell = (idx: number, carrier: string, val: number | null) =>
    setRows((rs) => rs.map((r, i) => (i === idx ? { ...r, [carrier]: val } : r)))
  const addRow = () => setRows((rs) => [...rs, { ...EMPTY_ROW }])
  const delRow = (idx: number) => {
    Dialog.confirm({
      content: `删除第 ${idx + 1} 行比对关系？`,
      onConfirm: () => setRows((rs) => (rs.length <= 1 ? [{ ...EMPTY_ROW }] : rs.filter((_, i) => i !== idx)))
    })
  }

  const buildRowsPayload = (): Record<string, number>[] | null => {
    const payload = rows
      .map((r) => {
        const o: Record<string, number> = {}
        for (const c of CARRIERS) {
          const v = r[c.code]
          if (v) o[c.code] = v
        }
        return o
      })
      .filter((o) => Object.keys(o).length > 0)
    const bad = payload.findIndex((o) => Object.keys(o).length === 1)
    if (bad >= 0) {
      Toast.show({ content: `第 ${bad + 1} 行只选了 1 个物料字段，一行至少需要 2 个物料才能比对` })
      return null
    }
    if (!payload.length) {
      Toast.show({ content: '请至少配置一行比对关系' })
      return null
    }
    return payload
  }

  /**
   * 建组后同步拉取金蝶包装图（POST /api/kingdee/images，后端取完才回，较慢）。
   * 按 status 最终态提示，均不阻断建组；失败/直连模式回退手动上传老流程。
   */
  const applyKingdeeImages = async (orderNo: string) => {
    try {
      const res = await fetchKingdeeImages(orderNo)
      if (res?.status === 'ready') {
        Toast.show({ icon: 'success', content: `金蝶包装图已全部获取（${res.got}/${res.expected}）` })
      } else if (res?.status === 'partial') {
        Toast.show({ content: `金蝶包装图部分获取（${res.got}/${res.expected}），缺失的物料请手动上传` })
      } else if (res?.status === 'failed') {
        Toast.show({ icon: 'fail', content: '金蝶包装图获取失败，请手动上传' })
      }
      // disabled（金蝶直连模式未接 MCP）：静默走手动上传老流程
    } catch {
      Toast.show({ icon: 'fail', content: '金蝶包装图获取失败，请手动上传' })
    }
  }

  /** 下一步：校验比对关系；带金蝶单号时保存行并同步触发生成外观提示，否则仅进入下一步（与以前一致） */
  const goNext = async () => {
    if (hintGenerating) return
    const payload = buildRowsPayload()
    if (!payload) return
    // 无金蝶单号：行为与以前完全一致，仅进入外观提示步骤，写库留给「保存」按钮
    if (!kingdeeOrder || !groupId) {
      setStep('hints')
      return
    }
    // 有单号：先进入外观提示步骤，再在该页 loading；PUT /rows 带 kingdee_order_no，
    // 后端取完图并生成好提示才返回（较慢，不设超时），成功后把提示回填到本页
    setStep('hints')
    setHintGenerating(true)
    try {
      const res: any = await saveGroupRowsApi(groupId, payload, kingdeeOrder)
      applyHintsResult(res)
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '保存比对关系失败' })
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
      Toast.show({ icon: 'success', content: '外观提示词已自动生成' })
    } else if (status === 'partial') {
      Toast.show({ content: `外观提示部分生成，缺失的物料请手动补充${res?.hints_error ? `：${res.hints_error}` : ''}` })
    } else if (status === 'failed') {
      Toast.show({ icon: 'fail', content: `外观提示自动生成失败，请手动上传${res?.hints_error ? `：${res.hints_error}` : ''}` })
    } else {
      // null：没触发自动生成（没带单号 / 图未就绪 / 直连模式），走手动上传老流程
      Toast.show({ content: '未触发自动生成，请手动上传物料外观提示' })
    }
  }

  const doSave = async () => {
    if (!groupId) return
    if (missingHints.length) {
      Toast.show({ content: `请先配置物料外观提示：${missingHints.map((c) => c.name).join('、')}` })
      return
    }
    const payload = buildRowsPayload()
    if (!payload) return
    setSaving(true)
    try {
      const hintsPayload: Record<string, string> = {}
      for (const c of hintCarriers) hintsPayload[c.code] = (hintView[c.code] || '').trim()
      await saveAppearanceHintsApi(groupId, hintsPayload)
      await saveGroupRowsApi(groupId, payload)
      Toast.show({
        icon: 'success',
        content: `已保存（${payload.length} 行比对关系 + 外观提示），返回扫一扫`,
        afterClose: () => navigate('/detect')
      })
      setHintDraft(null)
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '保存失败' })
    } finally {
      setSaving(false)
    }
  }

  // ---------------- 外观提示 ----------------

  const pickHintPhoto = async (carrier: { code: string; name: string }) => {
    if (!groupId) return
    let file: File
    try {
      file = await new Promise<File>((resolve, reject) => {
        const handler = Dialog.show({
          title: `选择「${carrier.name}」照片来源`,
          content: (
            <div className="gm-sheet">
              <Button block color="primary" fill="outline" onClick={() => { Dialog.clear(); resolve(pickFile('camera')) }}>
                拍照
              </Button>
              <Button block fill="outline" onClick={() => { Dialog.clear(); resolve(pickFile('album')) }}>
                从相册选择
              </Button>
              <Button block fill="none" onClick={() => { Dialog.clear(); reject(new Error('CANCELED')) }}>
                取消
              </Button>
            </div>
          ),
        })
        void handler
      })
    } catch (e) {
      if (!isCanceled(e)) Toast.show({ content: '选择图片失败' })
      return
    }
    try {
      validateFile(file)
    } catch (e: any) {
      Toast.show({ content: e?.message || '图片格式不支持' })
      return
    }
    setGeneratingHints((prev) => ({ ...prev, [carrier.code]: true }))
    try {
      const text = await generateAppearanceHint(groupId, carrier.code, file)
      if (!text) {
        Toast.show({ icon: 'fail', content: `「${carrier.name}」外观描述生成失败，请重试或手动编辑` })
        return
      }
      setHintDraft((prev) => ({ ...(prev ?? hints), [carrier.code]: text }))
      Toast.show({ content: `已生成「${carrier.name}」外观描述，保存后生效` })
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '外观描述生成失败' })
    } finally {
      setGeneratingHints((prev) => ({ ...prev, [carrier.code]: false }))
    }
  }

  const submitHintEdit = () => {
    if (!hintEdit) return
    const text = hintEdit.value.trim()
    setHintDraft((prev) => ({ ...(prev ?? hints), [hintEdit.code]: text }))
    Toast.show({ content: text ? '外观描述已更新，保存后生效' : '已清除，需重新配置' })
    setHintEdit(null)
  }

  const doClearHint = (carrier: { code: string; name: string }) => {
    Dialog.confirm({
      content: `清除「${carrier.name}」的外观描述？清除后需重新配置才能保存`,
      onConfirm: () => {
        setHintDraft((prev) => ({ ...(prev ?? hints), [carrier.code]: '' }))
        Toast.show({ content: '已清除，保存前需重新配置' })
      }
    })
  }

  // ---------------- 组管理（新建 / 编辑 / 复制 / 删除） ----------------

  /**
   * 复制源组的比对关系到新组。
   * 物料外观提示一律不复制：外观与具体品牌花色绑定，每个新建 / 复制的核对组都需重新上传。
   */
  const copyConfigTo = async (srcId: number, newGroupId: number) => {
    const src = await fetchGroupDetail(srcId)
    const payload = (src.rows || [])
      .map((r) => {
        const o: Record<string, number> = {}
        for (const c of CARRIERS) {
          const fid = r.cells?.[c.code]?.field_id
          if (fid) o[c.code] = fid
        }
        return o
      })
      .filter((o) => Object.keys(o).length > 0)
    if (payload.length) await saveGroupRowsApi(newGroupId, payload)
    return { rowCount: payload.length }
  }

  const submitMeta = async () => {
    if (!meta) return
    const name = meta.name.trim()
    if (!name) {
      Toast.show({ content: '请输入核对组名称' })
      return
    }
    setMetaSaving(true)
    try {
      if (meta.mode === 'create') {
        const g = await createGroup({ name, remark: meta.remark.trim() || undefined })
        const template = meta.copyDefault ? defaultTemplate : undefined
        if (template && template.id !== g.id) {
          const { rowCount } = await copyConfigTo(template.id, g.id)
          Toast.show({
            icon: 'success',
            content: `已创建（按「${template.name}」预置 ${rowCount} 行比对，物料外观请重新上传）`
          })
        } else {
          Toast.show({ icon: 'success', content: '核对组已创建' })
        }
        // 扫一扫带入任务单号：建组成功后同步取金蝶包装图（创建按钮 loading 持续到接口返回）
        if (meta.orderNo) {
          setKingdeeOrder(meta.orderNo)
          await applyKingdeeImages(meta.orderNo)
        }
        setMeta(null)
        loadGroups(g.id)
      } else if (meta.id) {
        await updateGroup(meta.id, { name, remark: meta.remark.trim() || undefined })
        Toast.show({ icon: 'success', content: '核对组已更新' })
        setMeta(null)
        loadGroups(meta.id)
      }
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '操作失败' })
    } finally {
      setMetaSaving(false)
    }
  }

  const doDelete = (g: CoreGroup) => {
    Dialog.confirm({
      title: '删除核对组',
      content: `确定删除「${g.name}」？该组的比对关系与外观提示将一并删除${g.batch_count ? `，已产生 ${g.batch_count} 个批次` : ''}`,
      confirmText: '删除',
      onConfirm: async () => {
        try {
          await deleteGroupApi(g.id)
          Toast.show({ icon: 'success', content: '已删除' })
          if (groupId === g.id) setGroupId(null)
          loadGroups()
        } catch (e: any) {
          Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '删除失败' })
        }
      }
    })
  }

  const doCopy = async (g: CoreGroup) => {
    setCopyingId(g.id)
    try {
      const created = await createGroup({ name: `${g.name}副本`, remark: g.remark })
      // 复制核对组仅复制比对关系，不复制外观提示
      const { rowCount } = await copyConfigTo(g.id, created.id)
      Toast.show({
        content: `已复制为「${created.name}」（${rowCount} 行比对，物料外观请重新上传）`
      })
      loadGroups(created.id)
    } catch (e: any) {
      Toast.show({ icon: 'fail', content: e?.response?.data?.detail || '复制失败' })
    } finally {
      setCopyingId(null)
    }
  }

  const current = groups.find((g) => g.id === groupId)

  // ---------------- 渲染：字段选择弹层 ----------------

  const pickerOptions = useMemo(() => {
    if (!picker) return []
    const carrier = picker.carrier
    const currentVal = rows[picker.rowIdx]?.[carrier] ?? null
    const used = usedFieldsByCarrier[carrier]
    const kw = pickerKeyword.trim()
    return (fields[carrier] || [])
      .filter((f) => f.id === currentVal || !used?.has(f.id))
      .filter((f) => !kw || f.field_label.includes(kw))
      .map((f) => ({ id: f.id, label: f.is_list ? `${f.field_label}（多值列）` : f.field_label }))
  }, [picker, rows, usedFieldsByCarrier, fields, pickerKeyword])

  // ---------------- 渲染 ----------------

  // 新建 / 编辑基础信息弹层：列表视图与配置视图都需挂载（否则列表页点击无反应）
  const metaPopup = (
    <Popup visible={!!meta} onMaskClick={() => setMeta(null)} bodyClassName="gm-meta" destroyOnClose>
      {meta && (
        <>
          <div className="gm-meta__title">{meta.mode === 'create' ? '新建数据核对组' : '编辑核对组'}</div>
          <div className="gm-meta__field">
            <span className="gm-meta__label">名称 *</span>
            <Input
              value={meta.name}
              onChange={(v) => setMeta({ ...meta, name: v })}
              placeholder="例如：隐形眼镜外包装核对组"
            />
          </div>
          <div className="gm-meta__field">
            <span className="gm-meta__label">备注</span>
            <TextArea
              rows={2}
              value={meta.remark}
              onChange={(v) => setMeta({ ...meta, remark: v })}
              placeholder="适用产品 / 系列说明（选填）"
            />
          </div>
          {meta.mode === 'create' && defaultTemplate && (
            <Checkbox
              checked={meta.copyDefault}
              onChange={(v) => setMeta({ ...meta, copyDefault: v })}
              className="gm-meta__copy"
            >
              复制「{defaultTemplate.name}」的比对关系（推荐，物料外观需重新上传）
            </Checkbox>
          )}
          <Button block color="primary" size="large" loading={metaSaving} onClick={submitMeta}>
            {meta.mode === 'create' ? '创建' : '保存'}
          </Button>
          <SafeArea position="bottom" />
        </>
      )}
    </Popup>
  )

  if (view === 'list') {
    return (
      <div className="gm-page">
        <header className="gm-header">
          <button className="gm-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/detect'))}>
            ‹ 返回
          </button>
          <h1 className="gm-title gm-title--sm">数据核对组</h1>
          {!writable && <span className="gm-readonly">只读（无配置权限）</span>}
        </header>
        <main className="gm-body">
          {listLoading ? (
            <div className="gm-center"><SpinLoading color="primary" /></div>
          ) : groups.length === 0 ? (
            <div className="gm-empty">
              <p>暂无数据核对组</p>
              {writable && (
                <Button color="primary" onClick={() => setMeta({ mode: 'create', name: '', remark: '', copyDefault: false })}>
                  新建核对组
                </Button>
              )}
            </div>
          ) : (
            <>
              <SearchBar
                placeholder="搜索核对组名称"
                value={keyword}
                onChange={setKeyword}
                className="gm-search"
              />
              {filteredGroups.length === 0 && (
                <div className="gm-empty"><p>无匹配「{keyword.trim()}」的核对组</p></div>
              )}
              {filteredGroups.map((g) => (
              <div className="gm-card" key={g.id} onClick={() => { setKingdeeOrder(undefined); loadGroups(g.id) }}>
                <div className="gm-card__head">
                  <span className="gm-card__name">{g.name}</span>
                  <span className="gm-card__arrow">›</span>
                </div>
                {g.remark && <p className="gm-card__remark">{g.remark}</p>}
                <div className="gm-card__tags">
                  <span className="gm-tag">{g.row_count} 行比对</span>
                  <span className="gm-tag gm-tag--blue">{g.batch_count} 个批次</span>
                </div>
                {writable && (
                  <div className="gm-card__actions" onClick={(e) => e.stopPropagation()}>
                    <Button size="mini" fill="outline" color="success" onClick={() => setMeta({ mode: 'edit', id: g.id, name: g.name, remark: g.remark || '', copyDefault: false })}>
                      编辑
                    </Button>
                    <Button size="mini" fill="outline" color="primary" loading={copyingId === g.id} onClick={() => doCopy(g)}>
                      复制
                    </Button>
                    <Button size="mini" fill="outline" color="danger" onClick={() => doDelete(g)}>
                      删除
                    </Button>
                  </div>
                )}
              </div>
            ))}
            </>
          )}
        </main>
        <footer className="gm-footer">
          {writable && groups.length > 0 && (
            <Button block color="primary" size="large" onClick={() => setMeta({ mode: 'create', name: '', remark: '', copyDefault: false })}>
              ＋ 新建核对组
            </Button>
          )}
          <SafeArea position="bottom" />
        </footer>
        {metaPopup}
      </div>
    )
  }

  // 配置视图
  return (
    <div className="gm-page">
      <header className="gm-header">
        <button className="gm-back" onClick={() => setView('list')}>‹ 返回</button>
        <h1 className="gm-title gm-title--sm">{current?.name || '核对组配置'}</h1>
        <div className="gm-steps">
          <span className={`gm-step${step === 'rows' ? ' gm-step--on' : ''}`}>1 比对关系</span>
          <span className="gm-step-line" />
          <span
            className={`gm-step${step === 'hints' ? ' gm-step--on' : ''}${step === 'rows' && writable ? ' gm-step--tap' : ''}`}
            onClick={() => { if (step === 'rows' && writable && !hintGenerating) goNext() }}
          >
            2 外观提示
          </span>
        </div>
      </header>

      <main className="gm-body">
        {hintGenerating ? (
          <div className="gm-center">
            <SpinLoading color="primary" />
            <p style={{ marginTop: 12, color: '#1677ff' }}>外观提示词生成中，请稍候…</p>
          </div>
        ) : configLoading ? (
          <div className="gm-center"><SpinLoading color="primary" /></div>
        ) : step === 'rows' ? (
          <>
            <p className="gm-note">
              每行选择需要互相比对的字段：AI 核验时同一行中各物料的字段值必须一致；留空的物料不参与该行比对。同一物料列的字段只能出现在一行中。
            </p>
            {rows.map((r, idx) => {
              const filled = CARRIERS.filter((c) => r[c.code]).length
              return (
                <div className="gm-row" key={idx}>
                  <div className="gm-row__head">
                    <span className="gm-row__title">第 {idx + 1} 行</span>
                    <span className={`gm-row__count${filled >= 2 ? '' : ' gm-row__count--bad'}`}>
                      已选 {filled} 个物料
                    </span>
                    {writable && rows.length > 1 && (
                      <button className="gm-row__del" onClick={() => delRow(idx)}>删除</button>
                    )}
                  </div>
                  {CARRIERS.map((c) => (
                    <button
                      key={c.code}
                      className="gm-cell"
                      disabled={!writable}
                      onClick={() => { setPicker({ rowIdx: idx, carrier: c.code }); setPickerKeyword('') }}
                    >
                      <span className="gm-cell__carrier">{c.name}</span>
                      <span className={`gm-cell__field${fieldLabel(r[c.code]) ? '' : ' gm-cell__field--empty'}`}>
                        {fieldLabel(r[c.code]) || '选择字段'}
                      </span>
                      {writable && <span className="gm-cell__arrow">›</span>}
                    </button>
                  ))}
                </div>
              )
            })}
            {writable && (
              <Button block fill="outline" color="primary" className="gm-addrow" onClick={addRow}>
                ＋ 添加一行
              </Button>
            )}
          </>
        ) : (
          <>
            <p className="gm-note">
              外观提示用于 AI 识别时区分物料，除「包装盒正面」为<b>选填</b>外其余载体必填。上传照片后 AI 自动生成描述（可手动编辑），点击「保存」才写入核对组。
            </p>
            {(hintDraft || generating) && <p className="gm-dirty">● 有未保存改动</p>}
            {hintCarriers.length === 0 ? (
              <div className="gm-empty"><p>该核对组暂无可配置载体</p></div>
            ) : (
              hintCarriers.map((c) => (
                <div className="gm-hint" key={c.code}>
                  <div className="gm-hint__head">
                    <span className="gm-hint__name">{c.name}</span>
                    {generatingHints[c.code] ? (
                      <span className="gm-hint__status gm-hint__status--doing">AI 生成中…</span>
                    ) : hintConfigured(c.code) ? (
                      <span className="gm-hint__status gm-hint__status--ok">已配置</span>
                    ) : OPTIONAL_HINT_CODES.has(c.code) ? (
                      <span className="gm-hint__status gm-hint__status--optional">未配置（选填）</span>
                    ) : (
                      <span className="gm-hint__status gm-hint__status--miss">未配置（必填）</span>
                    )}
                  </div>
                  {hintView[c.code] ? (
                    <p className="gm-hint__text">{hintView[c.code]}</p>
                  ) : (
                    <p className="gm-hint__text gm-hint__text--empty">尚未配置外观描述</p>
                  )}
                  {writable && (
                    <div className="gm-hint__actions">
                      <Button size="mini" color="primary" fill="outline" loading={generatingHints[c.code]} onClick={() => pickHintPhoto(c)}>
                        {hintConfigured(c.code) ? '重新生成' : '拍照/选图生成'}
                      </Button>
                      {hintConfigured(c.code) && !generatingHints[c.code] && (
                        <Button size="mini" fill="outline" onClick={() => setHintEdit({ code: c.code, name: c.name, value: hintView[c.code] })}>
                          编辑
                        </Button>
                      )}
                      {hintConfigured(c.code) && (
                        <Button size="mini" fill="outline" color="danger" onClick={() => doClearHint(c)}>清除</Button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </main>

      <footer className="gm-footer">
        {step === 'rows' ? (
          <Button block color="primary" size="large" disabled={!writable || hintGenerating} loading={hintGenerating} onClick={goNext}>
            下一步：配置外观提示
          </Button>
        ) : (
          <div className="gm-footer__row">
            <Button size="large" fill="outline" className="gm-footer__half" disabled={hintGenerating} onClick={() => setStep('rows')}>
              上一步
            </Button>
            <Button
              size="large" color="primary" className="gm-footer__half"
              loading={saving}
              disabled={!writable || missingHints.length > 0 || generating || hintGenerating}
              onClick={doSave}
            >
              保存
            </Button>
          </div>
        )}
        <SafeArea position="bottom" />
      </footer>

      {/* 字段选择弹层（替代 PC 下拉表格） */}
      <Popup
        visible={!!picker}
        onMaskClick={() => setPicker(null)}
        bodyClassName="gm-picker"
        destroyOnClose
      >
        {picker && (
          <>
            <div className="gm-picker__title">
              选择「{CARRIERS.find((c) => c.code === picker.carrier)?.name}」比对字段
            </div>
            <SearchBar
              placeholder="搜索字段名"
              value={pickerKeyword}
              onChange={setPickerKeyword}
              className="gm-picker__search"
            />
            <div className="gm-picker__list">
              {pickerOptions.length === 0 && (
                <p className="gm-picker__none">无可选字段（该物料字段已全部配置或无匹配）</p>
              )}
              {pickerOptions.map((o) => (
                <button
                  key={o.id}
                  className={`gm-picker__item${rows[picker.rowIdx]?.[picker.carrier] === o.id ? ' gm-picker__item--on' : ''}`}
                  onClick={() => { setCell(picker.rowIdx, picker.carrier, o.id); setPicker(null) }}
                >
                  {o.label}
                </button>
              ))}
              {rows[picker.rowIdx]?.[picker.carrier] && (
                <button
                  className="gm-picker__item gm-picker__item--clear"
                  onClick={() => { setCell(picker.rowIdx, picker.carrier, null); setPicker(null) }}
                >
                  清空该行该物料的选择
                </button>
              )}
            </div>
          </>
        )}
      </Popup>

      {/* 外观描述编辑弹层 */}
      <Popup visible={!!hintEdit} onMaskClick={() => setHintEdit(null)} bodyClassName="gm-hintedit" destroyOnClose>
        {hintEdit && (
          <>
            <div className="gm-hintedit__title">编辑外观描述 - {hintEdit.name}</div>
            <TextArea
              rows={6}
              maxLength={500}
              value={hintEdit.value}
              onChange={(v) => setHintEdit((p) => (p ? { ...p, value: v } : p))}
              placeholder="描述该物料的外观特征（颜色、形状、印刷内容等）；清空后保存视为未配置"
            />
            <div className="gm-hintedit__actions">
              <Button fill="outline" onClick={() => setHintEdit(null)}>取消</Button>
              <Button color="primary" onClick={submitHintEdit}>确定</Button>
            </div>
          </>
        )}
      </Popup>

      {metaPopup}
    </div>
  )
}
