import { pickUnits, resolveUnits } from '../../supabase/functions/_shared/allocate'
import type { Unit } from '../../supabase/functions/_shared/allocate'

const CAT = 'cat-1'
const u = (id: string, name: string, status = 'available', category_id = CAT): Unit =>
  ({ id, name, category_id, status })

const units: Unit[] = [
  u('a1', 'Arduino Uno R3'),
  u('a2', 'Arduino Uno R3'),
  u('a3', 'Arduino Uno R3', 'borrowed'),
  u('c1', 'Capteur DHT22'),
]

test('pickUnits assigne les unités disponibles du bon produit', () => {
  const r = pickUnits([{ equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 2 }], units)
  expect(r).toEqual({ ok: true, unitIds: ['a1', 'a2'] })
})

test('pickUnits refuse si stock insuffisant, avec le message exact', () => {
  const r = pickUnits([{ equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 3 }], units)
  expect(r).toEqual({ ok: false, error: 'Stock insuffisant pour Arduino Uno R3 (2 disponible(s), 3 demandé(s))' })
})

test('pickUnits gère plusieurs produits et fusionne les lignes dupliquées', () => {
  const r = pickUnits(
    [
      { equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 1 },
      { equipment_name: 'Capteur DHT22', category_id: CAT, quantity: 1 },
      { equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 1 },
    ],
    units,
  )
  expect(r.ok).toBe(true)
  if (r.ok) expect([...r.unitIds].sort()).toEqual(['a1', 'a2', 'c1'])
})

test('resolveUnits garde une unité encore disponible', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a1' }], units)
  expect(r).toEqual({ ok: true, resolved: [{ loan_item_id: 'li1', equipment_id: 'a1', changed: false }] })
})

test('resolveUnits échange contre une unité du même produit', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a3' }], units) // a3 borrowed
  expect(r).toEqual({ ok: true, resolved: [{ loan_item_id: 'li1', equipment_id: 'a1', changed: true }] })
})

test('resolveUnits honore un item sans equipment_id via la catégorie', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: null }], units)
  expect(r.ok).toBe(true)
  if (r.ok) expect(r.resolved[0].changed).toBe(true)
})

test('resolveUnits échoue avec le message exact quand plus rien n est disponible', () => {
  const onlyBorrowed: Unit[] = [u('a3', 'Arduino Uno R3', 'borrowed')]
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a3' }], onlyBorrowed)
  expect(r).toEqual({ ok: false, error: 'Stock épuisé pour Arduino Uno R3 — demande impossible à honorer' })
})

test('resolveUnits ne donne pas deux fois la même unité', () => {
  const r = resolveUnits(
    [
      { id: 'li1', category_id: CAT, equipment_id: 'a1' },
      { id: 'li2', category_id: CAT, equipment_id: 'a1' },
    ],
    units,
  )
  expect(r.ok).toBe(true)
  if (r.ok) {
    const ids = r.resolved.map(x => x.equipment_id)
    expect(new Set(ids).size).toBe(2)
  }
})
