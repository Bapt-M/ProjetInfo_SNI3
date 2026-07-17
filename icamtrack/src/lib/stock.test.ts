import { isLowStock, crossesLowStock } from '../../supabase/functions/_shared/stock'

test('stock faible à exactement 20 %', () => {
  expect(isLowStock(1, 5)).toBe(true)
})

test('pas de stock faible au-dessus de 20 %', () => {
  expect(isLowStock(2, 5)).toBe(false)
  expect(isLowStock(5, 5)).toBe(false)
})

test('total nul : jamais de stock faible', () => {
  expect(isLowStock(0, 0)).toBe(false)
})

test('franchissement du seuil détecté', () => {
  expect(crossesLowStock(2, 1, 5)).toBe(true) // 40 % -> 20 %
})

test('pas de re-alerte si déjà sous le seuil', () => {
  expect(crossesLowStock(1, 0, 5)).toBe(false) // 20 % -> 0 %
})

test('pas d alerte sans changement sous le seuil', () => {
  expect(crossesLowStock(3, 3, 5)).toBe(false)
})
