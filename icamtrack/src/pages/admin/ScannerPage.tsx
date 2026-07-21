import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { QrScanner } from '../../components/QrScanner'
import { PickupModal } from '../../components/PickupModal'
import { ReturnModal } from '../../components/ReturnModal'
import type { LoanRequest } from '../../lib/types'

export function ScannerPage() {
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loan, setLoan] = useState<LoanRequest | null>(null)
  const [mode, setMode] = useState<'pickup' | 'return' | null>(null)

  async function resolve(tokenRaw: string) {
    const token = tokenRaw.trim()
    if (!token) return
    setError(null)
    const { data, error: qErr } = await supabase
      .from('loan_requests')
      .select('*, student:profiles(id,full_name,email), items:loan_items(*, category:categories(id,name), equipment:equipment(id,name,serial_number,quality))')
      .eq('pickup_token', token)
      .maybeSingle()
    if (qErr || !data) { setError('Code inconnu.'); return }
    const l = data as LoanRequest
    if (l.status === 'accepted') { setLoan(l); setMode('pickup') }
    else if (l.status === 'active') { setLoan(l); setMode('return') }
    else { setError('Cette demande n\'est ni à retirer ni à rendre.') }
  }

  function close() { setLoan(null); setMode(null); setManual('') }

  return (
    <div className="p-4 sm:p-6 max-w-xl mx-auto">
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Scanner</h1>
      <div className="bg-bg border-2 border-fg p-4">
        <QrScanner onScan={resolve} />
        <div className="mt-4 flex gap-2">
          <input value={manual} onChange={e => setManual(e.target.value)} placeholder="Ou saisir le code manuellement"
            className="flex-1 border-2 border-border bg-surface px-3 py-2 text-sm font-mono text-fg focus:outline-none focus:border-fg" />
          <button onClick={() => resolve(manual)}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer transition-colors">
            Ouvrir
          </button>
        </div>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
      </div>
      {loan && mode === 'pickup' && <PickupModal loan={loan} onClose={close} />}
      {loan && mode === 'return' && <ReturnModal loan={loan} onClose={close} />}
    </div>
  )
}
