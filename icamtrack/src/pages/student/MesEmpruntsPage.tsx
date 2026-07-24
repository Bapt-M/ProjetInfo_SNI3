import { useMyLoanRequests } from '../../hooks/useLoanRequests'
import { classifyDueDate, daysLate } from '../../lib/equipmentStats'
import { QrCode } from '../../components/QrCode'

// Emprunts en cours (statut active) : matériel effectivement retiré, en attente
// de retour. Le QR code sert au retour ; les retards ressortent en rouge.
export function MesEmpruntsPage() {
  const { data: all, isLoading } = useMyLoanRequests()

  if (isLoading) return <p className="text-muted text-[11px] font-bold uppercase">Chargement...</p>

  const loans = all?.filter(r => r.status === 'active') ?? []

  return (
    <div>
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Mes emprunts</h1>
      {loans.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucun emprunt en cours.</p>}
      <div className="space-y-3">
        {loans.map(loan => {
          const isLate = classifyDueDate(loan.due_date) === 'late'
          return (
            <div key={loan.id} className={`bg-bg border p-4 hover:bg-surface transition-colors ${isLate ? 'border-pink bg-pink/5' : 'border-border'}`}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-bold uppercase text-xs tracking-wide text-fg">
                    {loan.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')}
                  </p>
                  <p className="text-muted text-[10px] font-mono mt-1">
                    Emprunté le {new Date(loan.created_at).toLocaleDateString('fr-FR')}
                  </p>
                  {loan.due_date && (
                    <p className={`text-[10px] font-mono mt-1 ${isLate ? 'text-pink font-bold' : 'text-muted'}`}>
                      À rendre le {new Date(loan.due_date).toLocaleDateString('fr-FR')}
                      {isLate && ` — en retard de ${daysLate(loan.due_date)} j ⚠`}
                    </p>
                  )}
                </div>
                <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-[1px] ${isLate ? 'border border-pink bg-pink/10 text-pink' : 'border border-yellow-text text-yellow-text'}`}>
                  {isLate ? 'En retard' : 'En cours'}
                </span>
              </div>
              {loan.pickup_token && (
                <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                  <QrCode value={loan.pickup_token} size={112} />
                  <p className="text-[10px] font-bold uppercase tracking-[1px] text-muted">
                    Présentez ce code pour le retour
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
