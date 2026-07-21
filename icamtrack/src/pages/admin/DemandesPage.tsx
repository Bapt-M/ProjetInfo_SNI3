import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { useAllLoanRequests } from '../../hooks/useLoanRequests'
import { supabase } from '../../lib/supabase'
import { useQueryClient } from '@tanstack/react-query'
import { PickupModal } from '../../components/PickupModal'
import type { LoanRequest, LoanItem } from '../../lib/types'

function ApproveModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const res = await supabase.functions.invoke('accept-loan-request', {
      body: { loan_id: loan.id },
    })
    setLoading(false)
    if (res.error) {
      // FunctionsHttpError : le message utile est dans le corps de la réponse
      const body = await (res.error as { context?: Response }).context?.json?.().catch(() => null)
      setError(body?.error ?? res.error.message)
      return
    }
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
    qc.invalidateQueries({ queryKey: ['equipment'] })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-bg border-2 border-fg shadow-xl w-full max-w-lg p-6">
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Accepter la demande</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-2">
          {loan.items?.map((item: LoanItem) => (
            <li key={item.id} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
              <span className="font-bold uppercase text-xs tracking-wide text-fg">
                {item.equipment?.name ?? item.category?.name}
              </span>
              {item.equipment?.serial_number && (
                <span className="font-mono text-[10px] text-muted shrink-0 ml-2">#{item.equipment.serial_number}</span>
              )}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Accepter'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function DemandesPage() {
  const { data: requests, isLoading } = useAllLoanRequests('pending')
  const { data: accepted } = useAllLoanRequests('accepted')
  const qc = useQueryClient()
  const [approving, setApproving] = useState<LoanRequest | null>(null)
  const [pickingUp, setPickingUp] = useState<LoanRequest | null>(null)

  async function reject(loan: LoanRequest) {
    const note = window.prompt('Motif du refus (optionnel)')
    await supabase.functions.invoke('reject-loan-request', {
      body: { loan_id: loan.id, admin_note: note ?? undefined },
    })
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
  }

  if (isLoading) return <p className="text-muted p-8 text-[11px] font-bold uppercase">Chargement...</p>

  return (
    <div className="p-4 sm:p-6">
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Demandes en attente</h1>
      {requests?.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucune demande en attente.</p>}
      <div className="space-y-3">
        {requests?.map(req => (
          <div key={req.id} className="bg-bg border border-border p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 hover:bg-surface transition-colors">
            <div className="min-w-0">
              <p className="font-bold uppercase text-xs tracking-wide text-fg">{req.student?.full_name}</p>
              <p className="text-muted text-xs mt-1">
                {req.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')}
                {' '}<span className="text-muted">({req.items?.length} item(s))</span>
              </p>
              <p className="text-muted text-[10px] mt-1 font-mono">
                {new Date(req.created_at).toLocaleDateString('fr-FR')}
                {req.due_date && ` · Retour prévu le ${new Date(req.due_date).toLocaleDateString('fr-FR')}`}
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setApproving(req)}
                className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[2px] border-2 border-success text-success hover:bg-success hover:text-white cursor-pointer transition-colors">
                <Check size={14} /> Accepter
              </button>
              <button onClick={() => reject(req)}
                className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[2px] border-2 border-pink text-pink hover:bg-pink hover:text-white cursor-pointer transition-colors">
                <X size={14} /> Refuser
              </button>
            </div>
          </div>
        ))}
      </div>
      {approving && <ApproveModal loan={approving} onClose={() => setApproving(null)} />}

      <h2 className="text-lg font-bold uppercase tracking-[-0.5px] text-fg mt-10 mb-4">À retirer</h2>
      {accepted?.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucun retrait en attente.</p>}
      <div className="space-y-3">
        {accepted?.map(req => (
          <div key={req.id} className="bg-bg border border-cyan/40 p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 hover:bg-surface transition-colors">
            <div className="min-w-0">
              <p className="font-bold uppercase text-xs tracking-wide text-fg">{req.student?.full_name}</p>
              <p className="text-muted text-xs mt-1">{req.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')}</p>
            </div>
            <button onClick={() => setPickingUp(req)}
              className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[2px] border-2 border-cyan text-cyan hover:bg-cyan hover:text-white cursor-pointer transition-colors">
              Retrait
            </button>
          </div>
        ))}
      </div>
      {pickingUp && <PickupModal loan={pickingUp} onClose={() => setPickingUp(null)} />}
    </div>
  )
}
