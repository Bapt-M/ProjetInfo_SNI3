import { motion } from 'framer-motion'
import { useEquipmentStats } from '../hooks/useDashboard'
import type { EquipmentQuality } from '../lib/types'

const qualityMeta: Record<EquipmentQuality, { label: string; color: string }> = {
  excellent: { label: 'Excellent',  color: '#2E9E5C' },
  good:      { label: 'Bon',        color: '#F6BE54' },
  fair:      { label: 'Correct',    color: '#EF9A1E' },
  poor:      { label: 'Usé',        color: '#A85A1E' },
  damaged:   { label: 'Endommagé',  color: '#E0531E' },
}

export function EquipmentStats() {
  const { data } = useEquipmentStats()
  const topBorrowed = data?.topBorrowed ?? []
  const quality = data?.quality
  const maxCount = topBorrowed[0]?.count ?? 1
  const totalQuality = quality ? Object.values(quality).reduce((a, b) => a + b, 0) || 1 : 1

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-border">
      {/* Top emprunté */}
      <div className="border-b sm:border-b-0 sm:border-r border-border p-6">
        <p className="text-[10px] font-bold uppercase tracking-[3px] text-muted border-b border-border pb-3 mb-5">
          Composants les plus empruntés
        </p>
        <div className="space-y-4">
          {topBorrowed.map((entry, i) => (
            <div key={entry.id}>
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-[2px] text-fg">
                  <span className="font-mono text-muted mr-2">{String(i + 1).padStart(2, '0')}</span>
                  {entry.name}
                </span>
                <span className="font-mono text-sm font-bold text-fg tabular-nums">{entry.count}</span>
              </div>
              <div className="h-[3px] bg-border w-full">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.round(entry.count / maxCount * 100)}%` }}
                  transition={{ duration: 0.7, delay: 0.2 + i * 0.05, ease: 'easeOut' }}
                  className="h-full bg-yellow"
                />
              </div>
            </div>
          ))}
          {!topBorrowed.length && (
            <p className="text-[11px] font-bold uppercase tracking-[2px] text-muted">Aucun emprunt enregistré.</p>
          )}
        </div>
      </div>

      {/* État du parc */}
      <div className="p-6">
        <p className="text-[10px] font-bold uppercase tracking-[3px] text-muted border-b border-border pb-3 mb-5">
          État des composants
        </p>
        <div className="space-y-4">
          {(Object.keys(qualityMeta) as EquipmentQuality[]).map((key, i) => {
            const meta = qualityMeta[key]
            const value = quality?.[key] ?? 0
            return (
              <div key={key}>
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-[2px]" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                  <span className="font-mono text-sm font-bold text-fg tabular-nums">{value}</span>
                </div>
                <div className="h-[3px] bg-border w-full">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.round(value / totalQuality * 100)}%` }}
                    transition={{ duration: 0.7, delay: 0.2 + i * 0.05, ease: 'easeOut' }}
                    className="h-full"
                    style={{ background: meta.color }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
