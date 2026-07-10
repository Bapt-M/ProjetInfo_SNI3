import type { EquipmentQuality } from './types'

export interface TopBorrowedEntry {
  id: string
  name: string
  count: number
}

interface BorrowedItem {
  equipment_id: string | null
  equipment?: { name: string } | null
}

// Agrège par nom de composant : plusieurs unités physiques du même modèle
// (ex. 10 « Arduino Uno R3 ») comptent pour un seul composant.
export function computeTopBorrowed(items: BorrowedItem[], limit = 5): TopBorrowedEntry[] {
  const counts = new Map<string, TopBorrowedEntry>()
  for (const item of items) {
    if (!item.equipment_id) continue
    const name = item.equipment?.name ?? '—'
    const entry = counts.get(name)
    if (entry) entry.count += 1
    else counts.set(name, { id: item.equipment_id, name, count: 1 })
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export type QualityBreakdown = Record<EquipmentQuality, number>

export function computeQualityBreakdown(equipment: { quality: EquipmentQuality }[]): QualityBreakdown {
  const breakdown: QualityBreakdown = { excellent: 0, good: 0, fair: 0, poor: 0, damaged: 0 }
  for (const eq of equipment) {
    if (eq.quality in breakdown) breakdown[eq.quality] += 1
  }
  return breakdown
}

export type DueClass = 'late' | 'soon' | 'ok'

const SOON_THRESHOLD_DAYS = 3

export function classifyDueDate(dueDate: string | null, today = new Date()): DueClass {
  if (!dueDate) return 'ok'
  const due = new Date(dueDate)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const diffDays = Math.round((due.getTime() - startOfToday.getTime()) / 86_400_000)
  if (diffDays < 0) return 'late'
  if (diffDays <= SOON_THRESHOLD_DAYS) return 'soon'
  return 'ok'
}

export function daysLate(dueDate: string, today = new Date()): number {
  const due = new Date(dueDate)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.max(0, Math.round((startOfToday.getTime() - due.getTime()) / 86_400_000))
}
