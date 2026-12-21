import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Input, Popup, Toast } from 'antd-mobile'
import jsQR from 'jsqr'
import { decodeImageFile } from '@/utils/qrcode'
import { isWework } from '@/utils/device'
import { initWeworkSDK, scanByWework } from '@/utils/wework'
import './qrScanner.css'

interface Props {
  visible: boolean
  onClose: () => void
  /** 识别成功回调，参数为二维码内容（即编号） */
  onResult: (text: string) => void
}

/** 逐帧解码间隔（毫秒），兼顾识别速度与功耗 */
const SCAN_INTERVAL = 100
/** 命中后停留展示「识别成功」的时长，随后直接回填并关闭 */
const SUCCESS_DELAY = 260

/** 当前环境是否支持实时摄像头（需 https 或 localhost） */
function cameraSupported() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export default function QrScanner({ visible, onClose, onResult }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number>(0)
  const timerRef = useRef<number>(0)
  const lastScanRef = useRef(0)
  const doneRef = useRef(false)

  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [success, setSuccess] = useState(false)
  /** 企微原生扫一扫是否可用（JS-SDK 鉴权通过） */
  const [nativeReady, setNativeReady] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [decoding, setDecoding] = useState(false)

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraReady(false)
  }, [])

  /**
   * 命中二维码：立即停止取景与解码，短暂展示成功态后直接回填编号。
   * 全程无二次确认，扫到即用。
   */
  const hit = useCallback(
    (text: string) => {
      if (doneRef.current) return
      const value = text.trim()
      if (!value) return
      doneRef.current = true
      stopCamera()
      setSuccess(true)
      setManualOpen(false)
      // 轻震动反馈，部分机型不支持则忽略
      try {
        navigator.vibrate?.(60)
      } catch {
        /* ignore */
      }
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => onResult(value), SUCCESS_DELAY)
    },
    [onResult, stopCamera],
  )

  /** 逐帧解码：完整画幅送入 jsQR，识别到即回填 */
  const scanFrame = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !streamRef.current) return

    const now = performance.now()
    if (now - lastScanRef.current >= SCAN_INTERVAL && video.readyState >= 2) {
      lastScanRef.current = now
      const vw = video.videoWidth
      const vh = video.videoHeight
      if (vw && vh) {
        // 限制解码分辨率：720px 长边在识别率与性能间较均衡
        const maxSide = 720
        const scale = Math.min(1, maxSide / Math.max(vw, vh))
        const w = Math.round(vw * scale)
        const h = Math.round(vh * scale)
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h

        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h)
          const img = ctx.getImageData(0, 0, w, h)
          const code = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' })
          if (code?.data) {
            hit(code.data)
            return
          }
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanFrame)
  }, [hit])

  const startCamera = useCallback(async () => {
    setCameraError('')
    if (!cameraSupported()) {
      setCameraError('当前环境不支持实时扫码（需 HTTPS 访问）')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      if (doneRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        video.setAttribute('playsinline', 'true')
        await video.play().catch(() => undefined)
        setCameraReady(true)
        rafRef.current = requestAnimationFrame(scanFrame)
      }
    } catch (e: any) {
      const name = e?.name || ''
      if (name === 'NotAllowedError') setCameraError('摄像头权限被拒绝，请在浏览器设置中允许后重试')
      else if (name === 'NotFoundError') setCameraError('未检测到可用的摄像头')
      else setCameraError('摄像头启动失败，可改用拍照识别或手动输入')
    }
  }, [scanFrame])

  // 打开时启动摄像头 / 预热企微扫码；关闭时释放全部资源
  useEffect(() => {
    if (!visible) return
    doneRef.current = false
    setSuccess(false)
    setCameraError('')
    setManualOpen(false)
    setManualCode('')
    setDecoding(false)
    setNativeReady(false)

    startCamera()

    // 企微环境额外准备原生扫一扫，作为摄像头不可用时的首选兜底
    if (isWework()) {
      initWeworkSDK()
        .then(() => setNativeReady(true))
        .catch(() => undefined)
    }

    return () => {
      stopCamera()
      window.clearTimeout(timerRef.current)
    }
  }, [visible, startCamera, stopCamera])

  /** 企微原生扫一扫（与微信扫一扫体验一致，扫完直接返回结果） */
  const startNativeScan = async () => {
    try {
      const text = await scanByWework()
      hit(text)
    } catch (e: any) {
      if (e?.message === 'CANCELED') return
      Toast.show({ content: '微信扫一扫不可用，请改用拍照识别' })
    }
  }

  /** 拍照识别：调起系统相机拍一张，再本地解码（http 环境下的兜底） */
  const captureByPhoto = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.setAttribute('capture', 'environment')
    input.style.display = 'none'
    document.body.appendChild(input)

    input.onchange = async () => {
      const file = input.files?.[0]
      input.remove()
      if (!file) return
      setDecoding(true)
      try {
        const text = await decodeImageFile(file)
        if (text) hit(text)
        else Toast.show({ icon: 'fail', content: '未识别到二维码，请对准重新拍摄' })
      } catch {
        Toast.show({ icon: 'fail', content: '图片解析失败，请重试' })
      } finally {
        setDecoding(false)
      }
    }
    input.click()
  }

  const confirmManual = () => {
    if (!manualCode.trim()) {
      Toast.show({ content: '请输入编号' })
      return
    }
    hit(manualCode)
  }

  if (!visible) return null

  const showOverlay = cameraReady && !success

  return (
    <div className="qr-scanner">
      <div className="qr-scanner__topbar">
        <button type="button" className="qr-scanner__back" onClick={onClose}>
          ← 返回
        </button>
        <span className="qr-scanner__title">扫一扫</span>
        <span className="qr-scanner__placeholder" />
      </div>

      <div className="qr-scanner__stage">
        <video ref={videoRef} className="qr-scanner__video" muted playsInline />
        <canvas ref={canvasRef} className="qr-scanner__canvas" hidden />

        {/* 取景框 + 扫描线动画（微信扫码视觉） */}
        {showOverlay && (
          <div className="qr-scanner__overlay">
            <div className="qr-scanner__frame">
              <span className="qr-scanner__corner qr-scanner__corner--tl" />
              <span className="qr-scanner__corner qr-scanner__corner--tr" />
              <span className="qr-scanner__corner qr-scanner__corner--bl" />
              <span className="qr-scanner__corner qr-scanner__corner--br" />
              <span className="qr-scanner__laser" />
            </div>
            <p className="qr-scanner__hint">将二维码放入框内，即可自动识别</p>
          </div>
        )}

        {/* 摄像头不可用 */}
        {!cameraReady && !success && (
          <div className="qr-scanner__mask">
            {cameraError ? (
              <div className="qr-scanner__fallback">
                <p className="qr-scanner__tip">{cameraError}</p>
                {nativeReady && (
                  <Button color="primary" onClick={startNativeScan}>
                    使用微信扫一扫
                  </Button>
                )}
              </div>
            ) : (
              <p className="qr-scanner__tip">正在启动摄像头…</p>
            )}
          </div>
        )}

        {/* 识别成功：短暂反馈后自动回填，无需确认 */}
        {success && (
          <div className="qr-scanner__success">
            <span className="qr-scanner__success-icon">
              <svg viewBox="0 0 52 52" aria-hidden="true">
                <circle cx="26" cy="26" r="24" fill="none" />
                <path d="M14 27.5 22 35.5 38 18.5" fill="none" />
              </svg>
            </span>
            <p className="qr-scanner__success-text">识别成功</p>
          </div>
        )}
      </div>

      <div className="qr-scanner__actions">
        <button type="button" className="qr-scanner__action" onClick={captureByPhoto} disabled={decoding}>
          {decoding ? '识别中…' : '拍照识别'}
        </button>
        <button type="button" className="qr-scanner__action" onClick={() => setManualOpen(true)}>
          手动输入
        </button>
      </div>

      <Popup
        visible={manualOpen}
        onMaskClick={() => setManualOpen(false)}
        onClose={() => setManualOpen(false)}
        bodyStyle={{
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          padding: '20px 16px calc(20px + env(safe-area-inset-bottom))',
        }}
      >
        <p className="qr-scanner__manual-title">手动输入编号</p>
        <Input
          value={manualCode}
          onChange={setManualCode}
          placeholder="请输入二维码中的编号"
          clearable
          onEnterPress={confirmManual}
          style={{
            '--font-size': '14px',
            '--placeholder-color': '#bbbfc4',
            border: '1px solid #e5e6eb',
            borderRadius: 8,
            padding: '10px 12px',
          }}
        />
        <Button block color="primary" size="large" style={{ marginTop: 16 }} onClick={confirmManual}>
          确定
        </Button>
      </Popup>
    </div>
  )
}