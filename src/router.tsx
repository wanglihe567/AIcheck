import { createBrowserRouter } from 'react-router-dom'
import AuthGuard from '@/components/AuthGuard'
import Detect from '@/pages/Detect'
import Verify from '@/pages/Verify'
import Login from '@/pages/Login'
import GroupManage from '@/pages/GroupManage'

/**
 * 移动端路由（两步流程）：
 * 第一步 初始化基线（扫一扫任务单号）→ 第二步 三合一 AI 核验。
 * PC 端入口在 src/main.tsx 中按设备分流到 src/pc。
 */
export const router = createBrowserRouter([
  {
    path: '/login',
    element: <Login />
  },
  {
    // 默认进入：第一步 初始化基线（扫一扫）
    path: '/',
    element: (
      <AuthGuard>
        <Detect />
      </AuthGuard>
    )
  },
  {
    path: '/detect',
    element: (
      <AuthGuard>
        <Detect />
      </AuthGuard>
    )
  },
  {
    path: '/verify/:id',
    element: (
      <AuthGuard>
        <Verify />
      </AuthGuard>
    )
  },
  {
    // 数据核对组管理（整合 PC 端功能，移动端交互整改版）
    path: '/groups',
    element: (
      <AuthGuard>
        <GroupManage />
      </AuthGuard>
    )
  }
])
