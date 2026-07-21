import { splitPickup, nextStatusAfterPickup, validateReturn } from '../../supabase/functions/_shared/fulfillment'

test('splitPickup accepte une couverture exacte', () => {
  expect(splitPickup(['a', 'b', 'c'], ['a', 'b'], ['c'])).toEqual({ ok: true, present: ['a', 'b'], missing: ['c'] })
})

test('splitPickup refuse un objet inconnu', () => {
  const r = splitPickup(['a', 'b'], ['a', 'z'], [])
  expect(r.ok).toBe(false)
})

test('splitPickup refuse un objet en double', () => {
  const r = splitPickup(['a', 'b'], ['a'], ['a'])
  expect(r.ok).toBe(false)
})

test('splitPickup refuse une couverture incomplète', () => {
  const r = splitPickup(['a', 'b', 'c'], ['a'], ['b'])
  expect(r.ok).toBe(false)
})

test('nextStatusAfterPickup : active si au moins un présent', () => {
  expect(nextStatusAfterPickup(2)).toBe('active')
  expect(nextStatusAfterPickup(0)).toBe('closed')
})

test('validateReturn accepte chaque objet une fois', () => {
  expect(validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }, { loan_item_id: 'b', returned: false }])).toEqual({ ok: true })
})

test('validateReturn refuse un doublon', () => {
  const r = validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }, { loan_item_id: 'a', returned: true }])
  expect(r.ok).toBe(false)
})

test('validateReturn refuse une couverture incomplète', () => {
  const r = validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }])
  expect(r.ok).toBe(false)
})
