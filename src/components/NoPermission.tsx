import './noPermission.css'

interface Props {
  /** 退出登录回调。传入则显示「退出登录」按钮（PC 端）；不传则不显示任何按钮（移动端） */
  onLogout?: () => void
}

/**
 * 公共「无权限访问」页面（PC 端 / 移动端通用）
 * 视觉移植自静态设计稿 version-1-light.html，样式见 noPermission.css。
 *
 * 按钮策略：
 * - 移动端（AuthGuard，不传 onLogout）：不显示任何操作按钮
 * - PC 端（pc/App.tsx，传 onLogout）：仅显示「退出登录」按钮
 */
export default function NoPermission({ onLogout }: Props) {
  return (
    <div className="np-root">
      <div className="np-orb a" />
      <div className="np-orb b" />

      <main className="np-stage" role="main">
        <div className="np-ghost" aria-hidden="true">403</div>

        <div className="np-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
            <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
            <circle cx="12" cy="15.4" r="1.1" fill="currentColor" stroke="none" />
          </svg>
        </div>

        <p className="np-eyebrow">Permission Denied</p>
        <h1 className="np-title">无权限访问</h1>
        <p className="np-desc">
          抱歉，你当前没有查看此页面的权限。
          <br />
          请检查登录状态，或联系管理员获取授权。
        </p>

        {onLogout ? (
          <div className="np-actions">
            <button type="button" className="np-btn np-btn-primary" onClick={onLogout}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </svg>
              退出登录
            </button>
          </div>
        ) : null}

        <div className="np-meta">
          <span>错误代码 403</span>
          <span className="np-dot" />
          <span>请确认身份与访问权限</span>
        </div>
      </main>
    </div>
  )
}
