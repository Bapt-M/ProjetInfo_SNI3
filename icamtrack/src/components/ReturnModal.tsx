import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQueryClient } from '@tanstack/react-query'
import { QUALITY_LABELS } from '../lib/types'
import type { LoanRequest, EquipmentQuality } from '../lib/types'

const QUALITIES: EquipmentQuality[] = ['excellent', 'good', 'fair', 'poor', 'damaged']

export function ReturnModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const items = loan.items ?? []
  const [state, setState] = useState<Record<string, { quality: EquipmentQuality; returned: boolean }>>(
    Object.fromEntries(items.map(i => [i.id, { quality: i.equipment?.quality ?? 'good', returned: true }])),
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const payload = items.map(i => ({ loan_item_id: i.id, quality: state[i.id].quality, returned: state[i.id].returned }))
    const res = await supabase.functions.invoke('return-loan-request', {
      body: { loan_id: loan.id, items: payload },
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
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Retour du matériel</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-3">
          {items.map(item => {
            const st = state[item.id]
            return (
              <li key={item.id} className="border-b border-border pb-3 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-xs tracking-wide text-fg">
                    {item.equipment?.name ?? item.category?.name}
                  </span>
                  <button onClick={() => setState(s => ({ ...s, [item.id]: { ...s[item.id], returned: !s[item.id].returned } }))}
                    className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${st.returned ? 'border-border text-muted hover:border-fg' : 'border-pink bg-pink text-white'}`}>
                    {st.returned ? 'Rendu' : 'Non rendu'}
                  </button>
                </div>
                {st.returned && (
                  <select value={st.quality}
                    onChange={e => setState(s => ({ ...s, [item.id]: { ...s[item.id], quality: e.target.value as EquipmentQuality } }))}
                    className="mt-2 bg-surface border-2 border-border px-2 py-1 text-xs text-fg focus:outline-none focus:border-fg">
                    {QUALITIES.map(q => <option key={q} value={q}>{QUALITY_LABELS[q]}</option>)}
                  </select>
                )}
              </li>
            )
          })}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Valider le retour'}
          </button>
        </div>
      </div>
    </div>
  )
}
