import { useEffect, useRef } from 'react'
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode'

let counter = 0

export function QrScanner({ onScan }: { onScan: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const cbRef = useRef(onScan)
  cbRef.current = onScan

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const id = `qr-reader-${++counter}`
    el.id = id

    let scanner: Html5Qrcode | null = null
    let cancelled = false
    try {
      scanner = new Html5Qrcode(id)
    } catch {
      return
    }

    let done = false
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 220 },
        decoded => {
          if (done) return
          done = true
          scanner?.stop().catch(() => {}).then(() => { if (!cancelled) cbRef.current(decoded) })
        },
        () => {},
      )
      .catch(() => {})

    return () => {
      cancelled = true
      try {
        // stop() lève une exception si le scan n'a pas démarré : on ne l'appelle
        // que s'il tourne réellement, et on avale toute erreur pour ne pas
        // faire planter le démontage React.
        if (scanner && scanner.getState() === Html5QrcodeScannerState.SCANNING) {
          scanner.stop().catch(() => {})
        }
      } catch {
        /* ignore */
      }
    }
  }, [])

  return <div ref={ref} className="w-full max-w-xs mx-auto" />
}
