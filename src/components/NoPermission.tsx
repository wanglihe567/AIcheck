/**
 * 公共「无权限访问」页面（PC 端 / 移动端通用）
 * 纯内联样式实现，不依赖 antd，两端均可直接渲染。
 */

interface Props {
  /** 当前登录用户名（可选，用于提示） */
  username?: string
  /** 退出登录回调（可选，传入则显示按钮） */
  onLogout?: () => void
}

export default function NoPermission({ username, onLogout }: Props) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f5f7fa',
        padding: 24,
      }}
    >
      <div
        style={{
          maxWidth: 420,
          width: '100%',
          background: '#fff',
          borderRadius: 12,
          boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
          padding: '40px 32px',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: 56, lineHeight: 1 }}>🚫</div>
        <h2 style={{ margin: '16px 0 8px', fontSize: 20, color: '#333' }}>无权限访问</h2>
        <p style={{ margin: '0 0 24px', fontSize: 14, color: '#666', lineHeight: 1.8 }}>
          {username ? (
            <>
              当前账号（<b>{username}</b>）
            </>
          ) : (
            '当前账号'
          )}
          没有访问本系统的权限。
        </p>
        {onLogout ? (
          <button
            onClick={onLogout}
            style={{
              border: 'none',
              borderRadius: 8,
              background: '#1677ff',
              color: '#fff',
              fontSize: 14,
              padding: '10px 32px',
              cursor: 'pointer',
            }}
          >
            退出登录
          </button>
        ) : null}
      </div>
    </div>
  )
}
