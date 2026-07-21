import { useEffect, useRef } from 'react'
import { Html5Qrcode } from 'html5-qrcode'

let counter = 0

export function QrScanner({ onScan }: { onScan: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const cbRef = useRef(onScan)
  cbRef.current = onScan

  useEffect(() => {
    const id = `qr-reader-${++counter}`
    if (ref.current) ref.current.id = id
    const scanner = new Html5Qrcode(id)
    let done = false
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 220 },
        decoded => {
          if (done) return
          done = true
          scanner.stop().catch(() => {}).then(() => cbRef.current(decoded))
        },
        () => {},
      )
      .catch(() => {})
    return () => { scanner.stop().catch(() => {}) }
  }, [])

  return <div ref={ref} className="w-full max-w-xs mx-auto" />
}
