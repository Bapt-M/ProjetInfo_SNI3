// Sélection d'unités physiques pour les demandes d'emprunt — module pur,
// aucune API Deno : importé par create/approve-loan-request et testé par Vitest.

export interface RequestedLine { equipment_name: string; category_id: string; quantity: number }
export interface Unit { id: string; name: string; category_id: string; status: string }
export interface LoanItemRef { id: string; category_id: string; equipment_id: string | null; category_name?: string }
export type PickResult = { ok: true; unitIds: string[] } | { ok: false; error: string }
export type ResolveResult =
  | { ok: true; resolved: Array<{ loan_item_id: string; equipment_id: string; changed: boolean }> }
  | { ok: false; error: string }

/** Choisit des unités disponibles pour chaque produit demandé (création de demande). */
export function pickUnits(requests: RequestedLine[], units: Unit[]): PickResult {
  // Fusionne les lignes dupliquées (même produit, même catégorie)
  const merged = new Map<string, RequestedLine>()
  for (const r of requests) {
    const key = `${r.category_id}::${r.equipment_name}`
    const m = merged.get(key)
    if (m) m.quantity += r.quantity
    else merged.set(key, { ...r })
  }

  const taken = new Set<string>()
  const unitIds: string[] = []
  for (const r of merged.values()) {
    const matching = units.filter(
      us => us.status === 'available' && us.name === r.equipment_name &&
        us.category_id === r.category_id && !taken.has(us.id),
    )
    if (matching.length < r.quantity) {
      return {
        ok: false,
        error: `Stock insuffisant pour ${r.equipment_name} (${matching.length} disponible(s), ${r.quantity} demandé(s))`,
      }
    }
    for (const us of matching.slice(0, r.quantity)) {
      taken.add(us.id)
      unitIds.push(us.id)
    }
  }
  return { ok: true, unitIds }
}

/** Re-résout les unités d'une demande au moment de la validation admin. */
export function resolveUnits(items: LoanItemRef[], units: Unit[]): ResolveResult {
  const byId = new Map(units.map(us => [us.id, us]))
  const taken = new Set<string>()
  const isFree = (us: Unit) => us.status === 'available' && !taken.has(us.id)
  const resolved: Array<{ loan_item_id: string; equipment_id: string; changed: boolean }> = []

  for (const item of items) {
    const current = item.equipment_id ? byId.get(item.equipment_id) : undefined

    if (current && isFree(current)) {
      taken.add(current.id)
      resolved.push({ loan_item_id: item.id, equipment_id: current.id, changed: false })
      continue
    }

    // Échange : même produit si on le connaît, sinon n'importe quelle unité de la catégorie
    const wantedName = current?.name
    const substitute = units.find(us =>
      isFree(us) && us.category_id === item.category_id &&
      (wantedName ? us.name === wantedName : true),
    )
    if (!substitute) {
      const label = wantedName ?? item.category_name ?? 'cette catégorie'
      return { ok: false, error: `Stock épuisé pour ${label} — demande impossible à honorer` }
    }
    taken.add(substitute.id)
    resolved.push({ loan_item_id: item.id, equipment_id: substitute.id, changed: true })
  }
  return { ok: true, resolved }
}
