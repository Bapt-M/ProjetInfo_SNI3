import { makePickupCode, normalizeLastName } from '../../supabase/functions/_shared/pickupCode'

test('normalizeLastName garde le nom de famille en majuscules sans accent', () => {
  expect(normalizeLastName('Éva Grathwohl')).toBe('GRATHWOHL')
  expect(normalizeLastName('Noé Weinum')).toBe('WEINUM')
  expect(normalizeLastName('jean-pierre Durand')).toBe('DURAND')
})

test('normalizeLastName retire les caractères non alphabétiques', () => {
  expect(normalizeLastName("O'Connor")).toBe('OCONNOR')
})

test('normalizeLastName retombe sur EMPRUNT si le nom est vide', () => {
  expect(normalizeLastName('')).toBe('EMPRUNT')
  expect(normalizeLastName('   ')).toBe('EMPRUNT')
})

test('makePickupCode compose NOM-<10 chiffres>', () => {
  expect(makePickupCode('Éva Grathwohl', '4829170356')).toBe('GRATHWOHL-4829170356')
})

test('makePickupCode génère par défaut un code au bon format', () => {
  const code = makePickupCode('Noé Weinum')
  expect(code).toMatch(/^[A-Z]+-\d{10}$/)
  expect(code.startsWith('WEINUM-')).toBe(true)
})
