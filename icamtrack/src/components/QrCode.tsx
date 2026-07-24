import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCode({ value, size = 160 }: { value: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    // Généré en haute résolution pour rester net une fois agrandi.
    QRCode.toDataURL(value, { width: 512, margin: 1 })
      .then(u => { if (alive) setUrl(u) })
      .catch(() => { if (alive) setUrl(null) })
    return () => { alive = false }
  }, [value])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!url) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Agrandir le QR code"
        className="block p-0 leading-none border-2 border-fg bg-white cursor-pointer hover:opacity-90 transition-opacity"
      >
        <img src={url} width={size} height={size} alt="QR code de la demande" className="block" />
      </button>

      {open && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-bg border-2 border-fg p-6 flex flex-col items-center gap-4"
            onClick={e => e.stopPropagation()}
          >
            <img src={url} alt="QR code de la demande" className="border-2 border-fg bg-white" style={{ width: 320, height: 320 }} />
            <p className="font-mono text-lg font-bold tracking-[2px] text-fg select-all text-center break-all">{value}</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </>
  )
}
