# SSO CAS Icam — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connexion à IcamTrack via le SSO Icam (protocole CAS), démontrable dès aujourd'hui avec un mock CAS local, activable sur `cas.icam.fr` par simple changement de variables.

**Architecture:** Edge Function `cas-auth` à deux routes (`/login` redirige vers le CAS, `/callback` valide le ticket côté serveur puis fabrique une session Supabase via magic link + `verifyOtp` côté front). Le parsing XML CAS est un module pur testé par Vitest. Un mock CAS Node sans dépendance permet la démo locale.

**Tech Stack:** Supabase Edge Functions (Deno), supabase-js v2 (`auth.admin`), React Router, Vitest, Node ≥ 20 (mock).

**Spec :** `docs/superpowers/specs/2026-07-16-sso-cas-icam-design.md`

## Global Constraints

- La connexion email/mot de passe existante reste intacte ; sans `VITE_CAS_AUTH_URL`, la page de login est strictement identique à aujourd'hui.
- `supabase/functions/cas-auth/cas.ts` ne doit utiliser **aucune API Deno** (importable par Vitest).
- Env de la fonction : `CAS_BASE_URL` (CAS vu du navigateur), `CAS_INTERNAL_URL` (CAS vu de la fonction, défaut `CAS_BASE_URL`), `APP_URL`. Déploiement avec `--no-verify-jwt`.
- Codes d'erreur de redirection : `ticket`, `email`, `session` — via `<APP_URL>/login?cas_error=<code>`.
- Mock CAS : port **3005**, préfixe `/cas`, aucune dépendance npm.
- Le fichier `supabase/functions/.env.cas.local` (clé service_role) n'est jamais commité — déjà couvert par la règle `*.local` de `icamtrack/.gitignore`.
- Tous les chemins ci-dessous sont relatifs à `icamtrack/`.

---

### Task 1: Module pur `cas.ts` (parsing XML CAS + nom depuis email)

**Files:**
- Create: `supabase/functions/cas-auth/cas.ts`
- Test: `src/lib/casParsing.test.ts`

**Interfaces:**
- Produces:
  - `type CasValidation = { success: true; user: string; email?: string; fullName?: string } | { success: false; code: string }`
  - `parseServiceValidateResponse(xml: string): CasValidation`
  - `fullNameFromEmail(email: string): string`
  - Task 3 importe ces trois exports depuis `./cas.ts`.

- [ ] **Step 1: Écrire les tests (échec attendu)**

Créer `src/lib/casParsing.test.ts` :

```typescript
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
```

- [ ] **Step 2: Vérifier que les tests échouent**

Run: `npm test -- casParsing`
Expected: FAIL — module `cas.ts` introuvable.

- [ ] **Step 3: Implémenter `cas.ts`**

Créer `supabase/functions/cas-auth/cas.ts` :

```typescript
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
```

- [ ] **Step 4: Vérifier que les tests passent**

Run: `npm test -- casParsing`
Expected: PASS (5 tests).

- [ ] **Step 5: Vérifier la suite complète et le typage**

Run: `npm test && npx tsc -b`
Expected: tous les tests verts, pas d'erreur TypeScript.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/cas-auth/cas.ts src/lib/casParsing.test.ts
git commit -m "feat: parsing des réponses CAS serviceValidate (module pur testé)"
```

---

### Task 2: Mock CAS local

**Files:**
- Create: `scripts/mock-cas.mjs`

**Interfaces:**
- Produces: serveur HTTP sur `http://localhost:3005` — `GET /cas/login?service=…` (formulaire email), `GET /cas/submit?service=…&email=…` (302 avec ticket), `GET /cas/p3/serviceValidate?ticket=…&service=…` (XML CAS 3.0, ticket à usage unique). Utilisé par Task 3 (validation) et Task 5 (E2E).

- [ ] **Step 1: Créer `scripts/mock-cas.mjs`**

```javascript
// Mock du serveur CAS Icam (Apereo) pour la démo locale du SSO.
// Aucune dépendance : node scripts/mock-cas.mjs
import http from 'node:http'
import crypto from 'node:crypto'

const PORT = 3005
const tickets = new Map() // ticket -> email (usage unique)

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)

  if (url.pathname === '/cas/login') {
    const service = url.searchParams.get('service') ?? ''
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><html lang="fr"><body style="font-family:sans-serif;max-width:420px;margin:80px auto">
      <h1>Mock CAS Icam</h1>
      <p>Simulateur local de cas.icam.fr — entrez un email pour « vous authentifier ».</p>
      <form action="/cas/submit" method="get">
        <input type="hidden" name="service" value="${esc(service)}">
        <input name="email" type="email" required placeholder="prenom.nom@2028.icam.fr" style="width:100%;padding:8px">
        <button style="margin-top:12px;padding:8px 16px">Se connecter</button>
      </form></body></html>`)
    return
  }

  if (url.pathname === '/cas/submit') {
    const service = url.searchParams.get('service')
    const email = url.searchParams.get('email')
    if (!service || !email) {
      res.writeHead(400)
      res.end('service et email requis')
      return
    }
    const ticket = 'ST-' + crypto.randomBytes(16).toString('hex')
    tickets.set(ticket, email)
    const sep = service.includes('?') ? '&' : '?'
    res.writeHead(302, { Location: `${service}${sep}ticket=${ticket}` })
    res.end()
    return
  }

  if (url.pathname === '/cas/p3/serviceValidate') {
    const ticket = url.searchParams.get('ticket')
    const email = ticket && tickets.get(ticket)
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' })
    if (!email) {
      res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationFailure code="INVALID_TICKET">ticket inconnu ou déjà consommé</cas:authenticationFailure>
</cas:serviceResponse>`)
      return
    }
    tickets.delete(ticket)
    res.end(`<cas:serviceResponse xmlns:cas="http://www.yale.edu/tp/cas">
  <cas:authenticationSuccess>
    <cas:user>${esc(email.split('@')[0])}</cas:user>
    <cas:attributes>
      <cas:mail>${esc(email)}</cas:mail>
    </cas:attributes>
  </cas:authenticationSuccess>
</cas:serviceResponse>`)
    return
  }

  res.writeHead(404)
  res.end('not found')
})

server.listen(PORT, () => console.log(`Mock CAS : http://localhost:${PORT}/cas/login`))
```

- [ ] **Step 2: Vérifier le cycle ticket complet en curl**

```bash
node scripts/mock-cas.mjs &
sleep 1
# 1. Page de login servie
curl -s "http://localhost:3005/cas/login?service=http://x/cb" | grep -o '<h1>Mock CAS Icam</h1>'
# 2. Soumission -> ticket dans le Location
TICKET=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:3005/cas/submit?service=http://x/cb&email=test.user@2028.icam.fr" | sed 's/.*ticket=//')
echo "ticket: $TICKET"
# 3. Validation -> XML succès avec l'email
curl -s "http://localhost:3005/cas/p3/serviceValidate?ticket=$TICKET&service=http://x/cb" | grep -o '<cas:mail>[^<]*</cas:mail>'
# 4. Rejeu du même ticket -> échec
curl -s "http://localhost:3005/cas/p3/serviceValidate?ticket=$TICKET&service=http://x/cb" | grep -o 'INVALID_TICKET'
kill %1
```

Expected: `<h1>Mock CAS Icam</h1>`, un ticket `ST-…`, `<cas:mail>test.user@2028.icam.fr</cas:mail>`, puis `INVALID_TICKET`.

- [ ] **Step 3: Commit**

```bash
git add scripts/mock-cas.mjs
git commit -m "feat: mock CAS local pour la démo SSO"
```

---

### Task 3: Edge Function `cas-auth`

**Files:**
- Create: `supabase/functions/cas-auth/index.ts`
- Create: `supabase/functions/.env.cas.local.example`

**Interfaces:**
- Consumes: `parseServiceValidateResponse`, `fullNameFromEmail`, `CasValidation` depuis `./cas.ts` (Task 1) ; le mock CAS (Task 2) pour la vérification.
- Produces: routes `GET <base>/login` (302 vers CAS) et `GET <base>/callback?ticket=…` (302 vers `<APP_URL>/auth/cas?token_hash=…` en succès, `<APP_URL>/login?cas_error=<ticket|email|session>` en échec). Task 4 consomme ces URLs.

- [ ] **Step 1: Créer `supabase/functions/cas-auth/index.ts`**

```typescript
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
```

- [ ] **Step 2: Créer `supabase/functions/.env.cas.local.example`**

```bash
# Copier vers .env.cas.local (ignoré par git via *.local) et remplir.
# Cible : démo locale avec le mock CAS (scripts/mock-cas.mjs) et le projet Supabase cloud.
SUPABASE_URL=https://<ref-du-projet>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<clé service_role — dashboard Supabase, Settings → API>
# CAS vu par le navigateur :
CAS_BASE_URL=http://localhost:3005/cas
# CAS vu par la fonction (functions serve tourne dans Docker) :
CAS_INTERNAL_URL=http://host.docker.internal:3005/cas
APP_URL=http://localhost:5173
```

- [ ] **Step 3: Créer `.env.cas.local` réel et servir la fonction**

Copier l'example, remplir `SUPABASE_URL` (celui de `icamtrack/.env.local`) et `SUPABASE_SERVICE_ROLE_KEY` (dashboard Supabase → Settings → API). Puis :

```bash
node scripts/mock-cas.mjs &
supabase functions serve cas-auth --no-verify-jwt --env-file supabase/functions/.env.cas.local &
sleep 5
```

Expected: la fonction sert sur `http://127.0.0.1:54321/functions/v1/cas-auth`. Si `supabase functions serve` exige la stack locale (`supabase start`), s'arrêter et le signaler plutôt que de lancer la stack complète sans accord.

- [ ] **Step 4: Vérifier `/login` (redirection vers le CAS)**

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "http://127.0.0.1:54321/functions/v1/cas-auth/login"
```

Expected: `302 http://localhost:3005/cas/login?service=http%3A%2F%2F127.0.0.1%3A54321%2Ffunctions%2Fv1%2Fcas-auth%2Fcallback` (host exact selon l'environnement).

- [ ] **Step 5: Vérifier `/callback` de bout en bout en curl**

```bash
TICKET=$(curl -s -o /dev/null -w '%{redirect_url}' "http://localhost:3005/cas/submit?service=http://127.0.0.1:54321/functions/v1/cas-auth/callback&email=cas.demo@2028.icam.fr" | sed 's/.*ticket=//')
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "http://127.0.0.1:54321/functions/v1/cas-auth/callback?ticket=$TICKET"
# Ticket invalide :
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "http://127.0.0.1:54321/functions/v1/cas-auth/callback?ticket=ST-bidon"
```

Expected: première commande → `302 http://localhost:5173/auth/cas?token_hash=…` ; seconde → `302 http://localhost:5173/login?cas_error=ticket`. Vérifier aussi dans le dashboard Supabase (table `profiles`) que `cas.demo@2028.icam.fr` a été créé avec `full_name` « Cas Demo ».

- [ ] **Step 6: Arrêter les serveurs et committer**

```bash
kill %1 %2
git add supabase/functions/cas-auth/index.ts supabase/functions/.env.cas.local.example
git commit -m "feat: Edge Function cas-auth (pont CAS -> session Supabase)"
```

---

### Task 4: Front — bouton Icam, page de retour, route

**Files:**
- Create: `src/pages/CasCallbackPage.tsx`
- Modify: `src/App.tsx` (ajout d'une route à côté de `/login`, ligne ~32)
- Modify: `src/pages/LoginPage.tsx`
- Test: `src/pages/LoginPage.test.tsx` (ajouts)

**Interfaces:**
- Consumes: URLs produites par Task 3 — le bouton pointe vers `<VITE_CAS_AUTH_URL>/login` ; la fonction redirige vers `/auth/cas?token_hash=…` et `/login?cas_error=<code>`.
- Produces: route `/auth/cas` (appelle `supabase.auth.verifyOtp({ type: 'email', token_hash })`), bouton conditionné à `import.meta.env.VITE_CAS_AUTH_URL`.

- [ ] **Step 1: Écrire les tests (échec attendu)**

Ajouter à la fin de `src/pages/LoginPage.test.tsx` (le mock `../lib/supabase` du haut du fichier reste inchangé) :

```tsx
test("pas de bouton CAS sans VITE_CAS_AUTH_URL", () => {
  render(
    <MemoryRouter>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  expect(screen.queryByText(/Connexion Icam/)).not.toBeInTheDocument()
})

test('affiche le bouton CAS quand VITE_CAS_AUTH_URL est défini', () => {
  vi.stubEnv('VITE_CAS_AUTH_URL', 'http://127.0.0.1:54321/functions/v1/cas-auth')
  render(
    <MemoryRouter>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  const link = screen.getByRole('link', { name: /Connexion Icam/ })
  expect(link).toHaveAttribute('href', 'http://127.0.0.1:54321/functions/v1/cas-auth/login')
  vi.unstubAllEnvs()
})

test('affiche le message correspondant à cas_error', () => {
  vi.stubEnv('VITE_CAS_AUTH_URL', 'http://127.0.0.1:54321/functions/v1/cas-auth')
  render(
    <MemoryRouter initialEntries={['/login?cas_error=ticket']}>
      <AuthProvider><LoginPage /></AuthProvider>
    </MemoryRouter>
  )
  expect(screen.getByText(/ticket CAS invalide/i)).toBeInTheDocument()
  vi.unstubAllEnvs()
})
```

- [ ] **Step 2: Vérifier que les nouveaux tests échouent**

Run: `npm test -- LoginPage`
Expected: les 3 nouveaux tests FAIL (bouton absent), les tests existants restent verts.

- [ ] **Step 3: Modifier `LoginPage.tsx`**

Remplacer l'import react-router-dom (ligne 2) :

```tsx
import { useNavigate, useSearchParams } from 'react-router-dom'
```

Ajouter au-dessus de `export function LoginPage()` :

```tsx
const CAS_ERROR_MESSAGES: Record<string, string> = {
  ticket: 'Connexion Icam refusée (ticket CAS invalide). Réessayez.',
  email: "Le CAS n'a pas transmis d'adresse email — contactez un administrateur.",
  session: 'Connexion Icam impossible pour le moment. Réessayez.',
}
```

Dans le composant, après `const navigate = useNavigate()` :

```tsx
  const [searchParams] = useSearchParams()
  const casAuthUrl = import.meta.env.VITE_CAS_AUTH_URL as string | undefined
  const casError = searchParams.get('cas_error')
```

Dans le JSX, juste avant `<motion.div` (le bloc carte, ligne ~88), insérer :

```tsx
        {casAuthUrl && (
          <div className="relative z-10 w-full max-w-sm mb-4">
            <a
              href={`${casAuthUrl}/login`}
              className="block w-full text-center bg-fg text-cyan font-mono font-bold text-sm uppercase tracking-wider py-3 border-2 border-fg hover:bg-cyan hover:text-black transition-colors"
            >
              Connexion Icam (SSO) →
            </a>
            {casError && (
              <div role="alert" className="mt-3 border-2 border-pink bg-pink/5 px-3 py-2 text-sm font-bold text-pink">
                {CAS_ERROR_MESSAGES[casError] ?? CAS_ERROR_MESSAGES.session}
              </div>
            )}
          </div>
        )}
```

- [ ] **Step 4: Créer `src/pages/CasCallbackPage.tsx`**

```tsx
import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Retour du pont CAS : échange le token_hash du magic link contre une session.
export function CasCallbackPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()

  useEffect(() => {
    const tokenHash = params.get('token_hash')
    if (!tokenHash) {
      navigate('/login?cas_error=session', { replace: true })
      return
    }
    supabase.auth.verifyOtp({ type: 'email', token_hash: tokenHash }).then(({ error }) => {
      // Succès : la session est posée, LoginPage redirige selon le rôle.
      navigate(error ? '/login?cas_error=session' : '/login', { replace: true })
    })
  }, [params, navigate])

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center">
      <span className="font-mono font-bold text-sm uppercase tracking-[2px] text-muted">
        Connexion Icam en cours…
      </span>
    </div>
  )
}
```

- [ ] **Step 5: Ajouter la route dans `src/App.tsx`**

Ajouter l'import à côté de celui de `LoginPage` :

```tsx
import { CasCallbackPage } from './pages/CasCallbackPage'
```

Ajouter sous `<Route path="/login" element={<LoginPage />} />` (ligne 32) :

```tsx
              <Route path="/auth/cas" element={<CasCallbackPage />} />
```

- [ ] **Step 6: Vérifier tests et typage**

Run: `npm test && npx tsc -b`
Expected: tous les tests verts (dont les 3 nouveaux), pas d'erreur TS.

- [ ] **Step 7: Commit**

```bash
git add src/pages/CasCallbackPage.tsx src/pages/LoginPage.tsx src/pages/LoginPage.test.tsx src/App.tsx
git commit -m "feat: bouton Connexion Icam et page de retour CAS"
```

---

### Task 5: E2E manuel avec le mock + documentation README

**Files:**
- Modify: `../README.md` (racine du repo — nouvelle section après « Lancement avec Docker », avant « ### Autres commandes »)

**Interfaces:**
- Consumes: tout ce qui précède (mock Task 2, fonction Task 3, front Task 4).

- [ ] **Step 1: Lancer les trois processus**

```bash
node scripts/mock-cas.mjs &
supabase functions serve cas-auth --no-verify-jwt --env-file supabase/functions/.env.cas.local &
VITE_CAS_AUTH_URL=http://127.0.0.1:54321/functions/v1/cas-auth npm run dev &
sleep 8
```

- [ ] **Step 2: Parcours navigateur complet**

Sur `http://localhost:5173/login` : le bouton « Connexion Icam (SSO) → » est visible → clic → page « Mock CAS Icam » → saisir un email inédit (ex. `demo.sso@2028.icam.fr`) → retour dans IcamTrack connecté (dashboard étudiant). Vérifier dans le dashboard Supabase que le profil existe avec `full_name` « Demo Sso ». Se déconnecter, refaire le parcours avec le même email → même compte, pas de doublon.

- [ ] **Step 3: Parcours d'erreur**

Ouvrir directement `http://localhost:5173/auth/cas` (sans token) → retour sur `/login` avec « Connexion Icam impossible pour le moment. Réessayez. »

- [ ] **Step 4: Arrêter les processus**

```bash
kill %1 %2 %3
```

- [ ] **Step 5: Ajouter la section au README racine**

Insérer après la section « Lancement avec Docker » (avant « ### Autres commandes ») :

```markdown
### Connexion Icam (SSO CAS) — démo locale

Le SSO de l'école (`cas.icam.fr`) est intégré via l'Edge Function `cas-auth`. Tant que la DSI n'a pas enregistré l'application auprès du CAS, la démo utilise un mock local :

```bash
cd icamtrack
cp supabase/functions/.env.cas.local.example supabase/functions/.env.cas.local  # puis remplir les clés

node scripts/mock-cas.mjs                                                        # terminal 1
supabase functions serve cas-auth --no-verify-jwt \
  --env-file supabase/functions/.env.cas.local                                   # terminal 2
VITE_CAS_AUTH_URL=http://127.0.0.1:54321/functions/v1/cas-auth npm run dev       # terminal 3
```

Le bouton « Connexion Icam (SSO) » apparaît sur la page de login (il est masqué si `VITE_CAS_AUTH_URL` n'est pas défini). Pour basculer sur le vrai CAS : déployer la fonction (`supabase functions deploy cas-auth --no-verify-jwt`), définir les secrets `CAS_BASE_URL=https://cas.icam.fr/cas` et `APP_URL`, pointer `VITE_CAS_AUTH_URL` vers l'URL cloud de la fonction, et faire enregistrer l'URL `…/cas-auth/callback` par la DSI.
```

- [ ] **Step 6: Commit**

```bash
git add ../README.md
git commit -m "docs: démo locale du SSO CAS dans le README"
```
