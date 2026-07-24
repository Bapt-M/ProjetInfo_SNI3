import { useMyLoanRequests } from '../../hooks/useLoanRequests'
import { QrCode } from '../../components/QrCode'
import type { LoanStatus } from '../../lib/types'

const statusLabel: Partial<Record<LoanStatus, { label: string; color: string }>> = {
  pending: { label: 'En attente', color: 'border border-border text-muted' },
  accepted: { label: 'Acceptée', color: 'border border-cyan text-cyan' },
  rejected: { label: 'Refusée', color: 'border border-pink text-pink' },
}

// « Mes demandes » couvre les demandes en cours de traitement (avant le retrait).
// Les emprunts en cours (statut active) vivent dans « Mes emprunts ».
const DEMANDE_STATUSES: LoanStatus[] = ['pending', 'accepted', 'rejected']

export function MesDemandesPage() {
  const { data: all, isLoading } = useMyLoanRequests()

  if (isLoading) return <p className="text-muted text-[11px] font-bold uppercase">Chargement...</p>

  const requests = all?.filter(r => DEMANDE_STATUSES.includes(r.status)) ?? []

  return (
    <div>
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Mes demandes</h1>
      {requests.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucune demande en cours.</p>}
      <div className="space-y-3">
        {requests.map(req => {
          const s = statusLabel[req.status]!
          return (
            <div key={req.id} className="bg-bg border border-border p-4 hover:bg-surface transition-colors">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-bold uppercase text-xs tracking-wide text-fg">
                    {req.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')}
                  </p>
                  <p className="text-muted text-[10px] font-mono mt-1">
                    Demandé le {new Date(req.created_at).toLocaleDateString('fr-FR')}
                  </p>
                  {req.admin_note && (
                    <p className="text-pink text-[10px] font-bold uppercase mt-1">Note : {req.admin_note}</p>
                  )}
                </div>
                <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-[1px] ${s.color}`}>{s.label}</span>
              </div>
              {req.status === 'accepted' && req.pickup_token && (
                <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                  <QrCode value={req.pickup_token} size={112} />
                  <p className="text-[10px] font-bold uppercase tracking-[1px] text-muted">
                    Présentez ce code pour retirer votre matériel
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
