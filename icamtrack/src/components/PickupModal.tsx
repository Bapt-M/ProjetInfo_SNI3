import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQueryClient } from '@tanstack/react-query'
import type { LoanRequest } from '../lib/types'

export function PickupModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const items = loan.items ?? []
  const [present, setPresent] = useState<Record<string, boolean>>(
    Object.fromEntries(items.map(i => [i.id, true])),
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const present_item_ids = items.filter(i => present[i.id]).map(i => i.id)
    const missing_item_ids = items.filter(i => !present[i.id]).map(i => i.id)
    const res = await supabase.functions.invoke('pickup-loan-request', {
      body: { loan_id: loan.id, present_item_ids, missing_item_ids },
    })
    setLoading(false)
    if (res.error) {
      const body = await (res.error as { context?: Response }).context?.json?.().catch(() => null)
      setError(body?.error ?? res.error.message)
      return
    }
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
    qc.invalidateQueries({ queryKey: ['equipment'] })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-bg border-2 border-fg shadow-xl w-full max-w-lg p-6">
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Retrait du matériel</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
              <span className="font-bold uppercase text-xs tracking-wide text-fg">
                {item.equipment?.name ?? item.category?.name}
                {item.equipment?.serial_number && <span className="font-mono text-[10px] text-muted ml-2">#{item.equipment.serial_number}</span>}
              </span>
              <div className="flex gap-1 shrink-0 ml-2">
                <button onClick={() => setPresent(p => ({ ...p, [item.id]: true }))}
                  className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${present[item.id] ? 'border-success bg-success text-white' : 'border-border text-muted hover:border-fg'}`}>
                  Présent
                </button>
                <button onClick={() => setPresent(p => ({ ...p, [item.id]: false }))}
                  className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${!present[item.id] ? 'border-pink bg-pink text-white' : 'border-border text-muted hover:border-fg'}`}>
                  Manquant
                </button>
              </div>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Valider le retrait'}
          </button>
        </div>
      </div>
    </div>
  )
}
