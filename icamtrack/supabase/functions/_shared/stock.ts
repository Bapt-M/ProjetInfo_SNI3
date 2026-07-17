// Seuil de stock faible (20 %) — module pur, aucune API Deno :
// importé par approve-loan-request et par les tests Vitest du front.

export function isLowStock(available: number, total: number): boolean {
  return total > 0 && available / total <= 0.2
}

export function crossesLowStock(availableBefore: number, availableAfter: number, total: number): boolean {
  return !isLowStock(availableBefore, total) && isLowStock(availableAfter, total)
}
