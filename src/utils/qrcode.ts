import jsQR from 'jsqr'

/** 加载图片，拿到可绘制的 HTMLImageElement */
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = url
  })
}

/**
 * 从图片文件里识别二维码内容。
 * 用于「拍照识别」兜底方案（http 局域网环境下无法使用实时摄像头）。
 * 识别不到返回 null。
 */
export async function decodeImageFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    // 大图先缩放，避免 getImageData 过慢（长边控制在 1600px 内）
    const maxSide = 1600
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, w, h)

    const data = ctx.getImageData(0, 0, w, h)
    const code = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' })
    return code?.data?.trim() || null
  } finally {
    URL.revokeObjectURL(url)
  }
}