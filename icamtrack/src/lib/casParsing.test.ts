import { parseServiceValidateResponse, fullNameFromEmail } from '../../supabase/functions/cas-auth/cas'

const successXml = `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationSuccess>
    <cas:user>eva.grathwohl</cas:user>
    <cas:attributes>
      <cas:mail>eva.grathwohl@2028.icam.fr</cas:mail>
      <cas:displayName>Eva Grathwohl</cas:displayName>
    </cas:attributes>
  </cas:authenticationSuccess>
</cas:serviceResponse>`

const failureXml = `<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationFailure code="INVALID_TICKET">ticket inconnu</cas:authenticationFailure>
</cas:serviceResponse>`

test('parse une réponse CAS succès avec attributs', () => {
  const r = parseServiceValidateResponse(successXml)
  expect(r).toEqual({
    success: true,
    user: 'eva.grathwohl',
    email: 'eva.grathwohl@2028.icam.fr',
    fullName: 'Eva Grathwohl',
  })
})

test('parse un succès sans attribut email', () => {
  const xml = successXml.replace(/<cas:mail>[^<]+<\/cas:mail>/, '')
  const r = parseServiceValidateResponse(xml)
  expect(r.success).toBe(true)
  if (r.success) expect(r.email).toBeUndefined()
})

test('parse un échec CAS avec son code', () => {
  expect(parseServiceValidateResponse(failureXml)).toEqual({ success: false, code: 'INVALID_TICKET' })
})

test('rejette un XML inattendu', () => {
  const r = parseServiceValidateResponse('<html>oops</html>')
  expect(r.success).toBe(false)
})

test('dérive le nom complet depuis un email icam', () => {
  expect(fullNameFromEmail('eva.grathwohl@2028.icam.fr')).toBe('Eva Grathwohl')
  expect(fullNameFromEmail('jean-pierre.durand@icam.fr')).toBe('Jean Pierre Durand')
})
