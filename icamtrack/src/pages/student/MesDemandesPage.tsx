import { useMyLoanRequests } from '../../hooks/useLoanRequests'
import { classifyDueDate, daysLate } from '../../lib/equipmentStats'
import { QrCode } from '../../components/QrCode'
import type { LoanStatus } from '../../lib/types'

const statusLabel: Record<LoanStatus, { label: string; color: string }> = {
  pending: { label: 'En attente', color: 'border border-border text-muted' },
  accepted: { label: 'Acceptée', color: 'border border-cyan text-cyan' },
  active: { label: 'En cours', color: 'border border-yellow-text text-yellow-text' },
  closed: { label: 'Clôturé', color: 'border border-success text-success' },
  rejected: { label: 'Refusé', color: 'border border-pink text-pink' },
}

export function MesDemandesPage() {
  const { data: requests, isLoading } = useMyLoanRequests()

  if (isLoading) return <p className="text-muted text-[11px] font-bold uppercase">Chargement...</p>

  return (
    <div>
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Mes demandes</h1>
      {requests?.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucune demande.</p>}
      <div className="space-y-3">
        {requests?.map(req => {
          const isLate = req.status === 'active' && classifyDueDate(req.due_date) === 'late'
          const s = isLate
            ? { label: 'En retard', color: 'border border-pink bg-pink/10 text-pink' }
            : statusLabel[req.status]
          return (
            <div key={req.id} className={`bg-bg border p-4 hover:bg-surface transition-colors ${isLate ? 'border-pink bg-pink/5' : 'border-border'}`}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-bold uppercase text-xs tracking-wide text-fg">
                    {req.items?.map(i => i.category?.name).join(', ')}
                  </p>
                  <p className="text-muted text-[10px] font-mono mt-1">
                    Demandé le {new Date(req.created_at).toLocaleDateString('fr-FR')}
                  </p>
                  {req.items?.some(i => i.equipment_id) && (
                    <p className="text-muted text-[10px] font-mono mt-1">
                      Items : {req.items?.filter(i => i.equipment?.name).map(i => i.equipment?.name).join(', ')}
                    </p>
                  )}
                  {req.status === 'active' && req.due_date && (
                    <p className={`text-[10px] font-mono mt-1 ${isLate ? 'text-pink font-bold' : 'text-muted'}`}>
                      À rendre le {new Date(req.due_date).toLocaleDateString('fr-FR')}
                      {isLate && ` — en retard de ${daysLate(req.due_date)} j ⚠`}
                    </p>
                  )}
                  {req.admin_note && (
                    <p className="text-pink text-[10px] font-bold uppercase mt-1">Note : {req.admin_note}</p>
                  )}
                </div>
                <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-[1px] ${s.color}`}>{s.label}</span>
              </div>
              {(req.status === 'accepted' || req.status === 'active') && req.pickup_token && (
                <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                  <QrCode value={req.pickup_token} size={112} />
                  <p className="text-[10px] font-bold uppercase tracking-[1px] text-muted">
                    {req.status === 'accepted'
                      ? 'Présentez ce code pour retirer votre matériel'
                      : 'Présentez ce code pour le retour'}
                  </p>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
