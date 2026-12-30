import { BrowserRouter, Navigate, Route, Routes, useNavigate, useLocation } from 'react-router-dom'
import { ConfigProvider, Layout, Menu, Dropdown, Modal, Form, Input, message, Space, Typography } from 'antd'
// 必须走 es/ 纯 ESM 入口：'antd/locale/zh_CN' 是 CJS shim（module.exports = require(...)），
// Vite interop 后 default 导入会得到 { default: localeValues } 包装对象，
// 导致 ConfigProvider 收到的 locale.Pagination 为 undefined，分页器文案回落为英文 "/ page"
import zhCN from 'antd/es/locale/zh_CN'
// DatePicker 面板的月份/星期名来自 dayjs locale（ConfigProvider 只管组件文案），需单独设为中文
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
dayjs.locale('zh-cn')
import 'antd/dist/reset.css'
import './index.css'
import {
  ApartmentOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  ExperimentOutlined,
  KeyOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  UnorderedListOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { AuthProvider, useAuth } from './auth'
import { hasSystemAccess } from '@/utils/keycloak'
import NoPermission from '@/components/NoPermission'
import Workbench from './pages/Workbench'
import Records from './pages/Records'
import Groups from './pages/Groups'
import Chat from './pages/Chat'
import FieldConfig from './pages/FieldConfig'
import VerifyConfig from './pages/VerifyConfig'
import AuditLogs from './pages/AuditLogs'
import { changePassword, errMsg } from './api'

const { Sider, Header, Content } = Layout

const STATUS_META: Record<string, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  ready: { color: 'processing', text: '待核验' },
  passed: { color: 'success', text: '通过(解锁)' },
  locked: { color: 'error', text: '异常锁定' },
  rechecking: { color: 'warning', text: '整改复检中' },
  closed: { color: 'default', text: '已关闭' },
}
export const statusTag = (s: string) => STATUS_META[s] || { color: 'default', text: s }

const CONCLUSION_META: Record<string, { color: string; text: string }> = {
  pass: { color: 'success', text: '一致通过' },
  inconsistent: { color: 'error', text: '信息不一致' },
  recognition_failed: { color: 'warning', text: '识别失败' },
}
export const conclusionTag = (s: string) => CONCLUSION_META[s] || { color: 'default', text: s || '-' }

function Shell() {
  const { user, can, loading, logout, keycloak } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()

  // 认证完全交给 Keycloak（login-required 会自动跳转 SSO），不再渲染本地登录表单。
  // 必须等 init 完成（loading=false）才渲染业务页，否则 localStorage 恢复的 user
  // 会让业务页在 token 就绪前发请求，导致无 token 401 → 重登录死循环
  if (loading || !user) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999' }}>
        正在跳转统一身份认证...
      </div>
    )
  }

  // 登录校验通过后再校验一层权限：
  // tokenParsed.resource_access.ebmedical_verification.roles 需含 dv-system-access，否则显示无权限页面
  if (!hasSystemAccess(keycloak)) {
    return <NoPermission onLogout={logout} />
  }

  // 已登录但后端未授予任何业务权限：提示去 Keycloak 分配角色
  if (!user.permissions.includes('*') && user.permissions.length === 0) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', padding: 24, textAlign: 'center' }}>
        当前账号（{user.real_name || user.username}）没有任何业务权限。
        <br />
        请联系管理员在 Keycloak 中为该用户分配角色后重新登录。
      </div>
    )
  }

  const menus = [
    can('batch:create') && { key: '/workbench', icon: <ExperimentOutlined />, label: '核验工作台' },
    can('batch:view') && { key: '/records', icon: <UnorderedListOutlined />, label: '核验记录' },
    can('config:view') && { key: '/groups', icon: <ApartmentOutlined />, label: '数据核对组' },
    can('config:view') && { key: '/config', icon: <SettingOutlined />, label: '字段配置' },
    can('config:view') && { key: '/verify-config', icon: <SafetyCertificateOutlined />, label: '校验配置' },
    can('audit:view') && { key: '/audit', icon: <AuditOutlined />, label: '审计日志' },
  ].filter(Boolean) as { key: string; icon: any; label: string }[]

  // 聊天页 /chat/:id 属于工作台流程，菜单高亮落在「核验工作台」
  const activeMenu = loc.pathname.startsWith('/chat/') ? '/workbench' : loc.pathname

  const doLogout = () => {
    // 走 Keycloak 登出并回跳 SSO
    logout()
  }

  const pwdModal = () => {
    const [form] = Form.useForm()
    Modal.confirm({
      title: '修改密码',
      icon: <KeyOutlined />,
      content: (
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="old_password" label="原密码" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="new_password" label="新密码" rules={[{ required: true, min: 6 }]}>
            <Input.Password />
          </Form.Item>
        </Form>
      ),
      onOk: async () => {
        const v = await form.validateFields()
        try {
          await changePassword(v.old_password, v.new_password)
          message.success('密码已修改')
        } catch (e) {
          message.error(errMsg(e))
          throw e
        }
      },
    })
  }

  return (
    // 两列布局：整体锁定视口高度不外溢滚动，左侧菜单固定，仅右侧内容区滚动
    <Layout style={{ height: '100vh', overflow: 'hidden' }}>
      <Sider theme="dark" width={220} style={{ overflow: 'hidden' }}>
        <div style={{ height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: 15, padding: '0 12px', textAlign: 'center' }}>
          外包装信息一致性
          <br />
          AI 核验系统
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[activeMenu]}
          items={menus}
          onClick={(e) => nav(e.key)}
        />
      </Sider>
      <Layout style={{ overflow: 'hidden' }}>
        <Header style={{ background: '#fff', flex: '0 0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingInline: 24 }}>
          <Typography.Text type="secondary">医疗器械外包量产现场 · 封口贴 / 铝箔 / 包装盒 / 任务单 / 厂商代码</Typography.Text>
          <Dropdown
            menu={{
              items: [
                { key: 'pwd', icon: <KeyOutlined />, label: '修改密码', onClick: pwdModal },
                { type: 'divider' },
                { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: doLogout },
              ],
            }}
          >
            <Space style={{ cursor: 'pointer' }}>
              <UserOutlined />
              {user.real_name || user.username}（{user.role_name}）
            </Space>
          </Dropdown>
        </Header>
        {/* 唯一滚动容器：页面内容超高时只在这块区域滚，表头 / 侧边栏保持不动 */}
        <Content style={{ margin: 16, flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
          <Routes>
            <Route path="/" element={<Navigate to={can('batch:create') ? '/workbench' : '/records'} />} />
            <Route path="/workbench" element={<Workbench />} />
            <Route path="/records" element={<Records />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/chat/:batchId" element={<Chat />} />
            <Route path="/config" element={<FieldConfig />} />
            <Route path="/verify-config" element={<VerifyConfig />} />
            <Route path="/audit" element={<AuditLogs />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  )
}

export default function App() {
  return (
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#1677ff' } }}>
      <AuthProvider>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </AuthProvider>
    </ConfigProvider>
  )
}

export { CheckCircleOutlined }
