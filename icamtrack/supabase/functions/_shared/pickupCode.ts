// Génère un code de retrait/rendu lisible : NOMDEFAMILLE-<10 chiffres>
// (ex. GRATHWOHL-4829170356). Module pur : aucune API Deno spécifique
// (crypto.getRandomValues est disponible en Deno, navigateur et Vitest).

export function normalizeLastName(fullName: string): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean)
  const last = parts.length ? parts[parts.length - 1] : ''
  const ascii = last.normalize('NFD').replace(/[̀-ͯ]/g, '') // retire les accents
  const clean = ascii.replace(/[^A-Za-z]/g, '').toUpperCase()
  return clean || 'EMPRUNT'
}

function randomDigits(n: number): string {
  const arr = new Uint8Array(n)
  ;(globalThis.crypto ?? crypto).getRandomValues(arr)
  return Array.from(arr, b => (b % 10).toString()).join('')
}

/** Code lisible pour une demande. `digits` n'est fourni que par les tests. */
export function makePickupCode(fullName: string, digits?: string): string {
  return `${normalizeLastName(fullName)}-${digits ?? randomDigits(10)}`
}
