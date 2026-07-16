import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { parseServiceValidateResponse, fullNameFromEmail } from './cas.ts'

const CAS_BASE_URL = Deno.env.get('CAS_BASE_URL')!
const CAS_INTERNAL_URL = Deno.env.get('CAS_INTERNAL_URL') ?? CAS_BASE_URL
const APP_URL = Deno.env.get('APP_URL')!

const redirect = (url: string) =>
  new Response(null, { status: 302, headers: { Location: url } })

const loginError = (code: 'ticket' | 'email' | 'session') =>
  redirect(`${APP_URL}/login?cas_error=${code}`)

serve(async (req) => {
  const url = new URL(req.url)

  // Point d'entrée : renvoie le navigateur vers le CAS
  if (url.pathname.endsWith('/login')) {
    const serviceUrl = `${url.origin}${url.pathname.replace(/\/login$/, '/callback')}`
    return redirect(`${CAS_BASE_URL}/login?service=${encodeURIComponent(serviceUrl)}`)
  }

  // Retour du CAS : validation du ticket puis fabrication de la session
  if (url.pathname.endsWith('/callback')) {
    const ticket = url.searchParams.get('ticket')
    if (!ticket) return loginError('ticket')

    const serviceUrl = `${url.origin}${url.pathname}`
    const validateUrl =
      `${CAS_INTERNAL_URL}/p3/serviceValidate` +
      `?service=${encodeURIComponent(serviceUrl)}&ticket=${encodeURIComponent(ticket)}`
    const parsed = parseServiceValidateResponse(await (await fetch(validateUrl)).text())

    if (!parsed.success) {
      console.error('Validation CAS échouée:', parsed.code)
      return loginError('ticket')
    }
    if (!parsed.email) {
      console.error('Réponse CAS sans attribut email pour', parsed.user)
      return loginError('email')
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { error: createErr } = await admin.auth.admin.createUser({
      email: parsed.email,
      email_confirm: true,
      user_metadata: { full_name: parsed.fullName ?? fullNameFromEmail(parsed.email) },
    })
    const alreadyExists =
      createErr && (createErr.code === 'email_exists' || createErr.message.includes('already been registered'))
    if (createErr && !alreadyExists) {
      console.error('createUser:', createErr)
      return loginError('session')
    }

    const { data, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: parsed.email,
    })
    if (linkErr || !data?.properties?.hashed_token) {
      console.error('generateLink:', linkErr)
      return loginError('session')
    }

    return redirect(`${APP_URL}/auth/cas?token_hash=${encodeURIComponent(data.properties.hashed_token)}`)
  }

  return new Response('Not found', { status: 404 })
})
