// Parsing de la réponse XML CAS 3.0 (p3/serviceValidate) — module pur,
// aucune API Deno : il est aussi importé par les tests Vitest du front.

export type CasValidation =
  | { success: true; user: string; email?: string; fullName?: string }
  | { success: false; code: string }

export function parseServiceValidateResponse(xml: string): CasValidation {
  const failure = xml.match(/<cas:authenticationFailure[^>]*code="([^"]*)"/)
  if (failure) return { success: false, code: failure[1] }
  if (!/<cas:authenticationSuccess>/.test(xml)) return { success: false, code: 'UNPARSEABLE' }

  const user = xml.match(/<cas:user>([^<]+)<\/cas:user>/)?.[1]
  if (!user) return { success: false, code: 'NO_USER' }

  const email = xml.match(/<cas:(?:mail|email)>([^<]+)<\/cas:(?:mail|email)>/)?.[1]
  const fullName = xml.match(/<cas:(?:displayName|cn)>([^<]+)<\/cas:(?:displayName|cn)>/)?.[1]
  return { success: true, user, email, fullName }
}

export function fullNameFromEmail(email: string): string {
  return email
    .split('@')[0]
    .split(/[._-]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
}
