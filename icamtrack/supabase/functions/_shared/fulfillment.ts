// Décisions d'état pour le retrait et le retour — module pur, aucune API Deno :
// importé par pickup/return-loan-request et testé par Vitest.

export type SplitResult =
  | { ok: true; present: string[]; missing: string[] }
  | { ok: false; error: string }

export function splitPickup(itemIds: string[], presentIds: string[], missingIds: string[]): SplitResult {
  const all = new Set(itemIds)
  const seen = new Set<string>()
  for (const id of [...presentIds, ...missingIds]) {
    if (!all.has(id)) return { ok: false, error: `Objet inconnu dans la demande : ${id}` }
    if (seen.has(id)) return { ok: false, error: `Objet en double : ${id}` }
    seen.add(id)
  }
  if (seen.size !== all.size) return { ok: false, error: 'Tous les objets doivent être marqués présent ou manquant.' }
  return { ok: true, present: [...presentIds], missing: [...missingIds] }
}

export function nextStatusAfterPickup(presentCount: number): 'active' | 'closed' {
  return presentCount >= 1 ? 'active' : 'closed'
}

export type ReturnEntry = { loan_item_id: string; returned: boolean }
export type ReturnValidation = { ok: true } | { ok: false; error: string }

export function validateReturn(itemIds: string[], entries: ReturnEntry[]): ReturnValidation {
  const all = new Set(itemIds)
  const seen = new Set<string>()
  for (const e of entries) {
    if (!all.has(e.loan_item_id)) return { ok: false, error: `Objet inconnu dans la demande : ${e.loan_item_id}` }
    if (seen.has(e.loan_item_id)) return { ok: false, error: `Objet en double : ${e.loan_item_id}` }
    seen.add(e.loan_item_id)
  }
  if (seen.size !== all.size) return { ok: false, error: 'Chaque objet doit avoir un état de retour.' }
  return { ok: true }
}
