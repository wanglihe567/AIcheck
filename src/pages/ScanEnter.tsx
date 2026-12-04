import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input, NavBar, SafeArea, Toast } from 'antd-mobile'
import QrScanner from '@/components/QrScanner'
import './scanEnter.css'

/**
 * 扫码进入：通过扫一扫把二维码内容（一串编号）回填到输入框。
 */
export default function ScanEnter() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [scanning, setScanning] = useState(false)

  const handleScanResult = (text: string) => {
    setCode(text)
    setScanning(false)
    Toast.show({ icon: 'success', content: '已识别编号' })
  }

  return (
    <div className="scan-enter">
      <NavBar onBack={() => navigate('/')}>扫码进入</NavBar>

      <main className="scan-enter__body">
        <section className="scan-enter__card">
          <div className="scan-enter__field">
            <label className="scan-enter__label">编号</label>
            <div className="scan-enter__input-row">
              <Input
                value={code}
                onChange={setCode}
                placeholder="扫描结果会自动出现在这里，也可手动输入"
                clearable
              />
              <button
                type="button"
                className="scan-enter__clear"
                onClick={() => setCode('')}
                disabled={!code}
              >
                清空
              </button>
            </div>
          </div>

          <Button block color="primary" size="large" onClick={() => setScanning(true)}>
            打开扫一扫
          </Button>
        </section>
      </main>

      <SafeArea position="bottom" />

      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onResult={handleScanResult}
      />
    </div>
  )
}