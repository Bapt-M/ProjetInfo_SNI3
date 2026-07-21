import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCode({ value, size = 160 }: { value: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(value, { width: size, margin: 1 })
      .then(u => { if (alive) setUrl(u) })
      .catch(() => { if (alive) setUrl(null) })
    return () => { alive = false }
  }, [value, size])
  if (!url) return null
  return <img src={url} width={size} height={size} alt="QR code de la demande" className="border-2 border-fg bg-white" />
}
