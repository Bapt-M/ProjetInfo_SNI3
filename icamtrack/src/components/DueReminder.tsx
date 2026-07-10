import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { classifyDueDate, daysLate } from '../lib/equipmentStats'
import type { LoanRequest } from '../lib/types'

interface Props {
  loans: LoanRequest[]
  linkTo: string
  getLabel: (loan: LoanRequest) => string
}

export function DueReminder({ loans, linkTo, getLabel }: Props) {
  const active = loans.filter(l => l.status === 'active' && l.due_date)
  const late = active.filter(l => classifyDueDate(l.due_date) === 'late')
  const soon = active.filter(l => classifyDueDate(l.due_date) === 'soon')
  if (!late.length && !soon.length) return null

  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-0">
      {late.length > 0 && (
        <Link to={linkTo} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-2 border-pink bg-pink/5 hover:bg-pink/10 transition-colors">
          <span className="text-[10px] font-bold uppercase tracking-[2px] text-pink">
            ⚠ En retard — {late.map(l => `${getLabel(l)} (${daysLate(l.due_date!)} j)`).join(' · ')}
          </span>
          <span className="text-[10px] font-bold text-pink shrink-0">→</span>
        </Link>
      )}
      {soon.length > 0 && (
        <Link to={linkTo} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-2 border-yellow bg-yellow/5 hover:bg-yellow/10 transition-colors">
          <span className="text-[10px] font-bold uppercase tracking-[2px] text-yellow-text">
            À rendre bientôt — {soon.map(l => `${getLabel(l)} (${new Date(l.due_date!).toLocaleDateString('fr-FR')})`).join(' · ')}
          </span>
          <span className="text-[10px] font-bold text-yellow-text shrink-0">→</span>
        </Link>
      )}
    </motion.div>
  )
}
