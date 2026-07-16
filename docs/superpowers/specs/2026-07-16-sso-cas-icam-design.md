# SSO CAS Icam pour IcamTrack

**Date :** 2026-07-16
**Statut :** validé

## Objectif

Permettre la connexion à IcamTrack avec le compte Icam via le SSO de l'école (`https://cas.icam.fr/cas`, serveur Apereo CAS), sans toucher au reste de l'app (RLS, rôles, hooks). L'accès DSI n'étant pas encore accordé, tout est développé et démontrable avec un **mock CAS local** ; le passage au vrai CAS ne demande que des changements de variables d'environnement, zéro code.

La connexion email/mot de passe existante reste en place, côte à côte avec le bouton « Connexion Icam ».

Hors périmètre : suppression du formulaire email/mot de passe, mapping des rôles depuis les attributs CAS (la promotion admin reste manuelle en SQL), single logout CAS.

## Architecture

Pont CAS → Supabase par Edge Function : le navigateur fait l'aller-retour vers le CAS, l'Edge Function valide le ticket côté serveur puis fabrique une session Supabase standard via magic link. Aucun token de session ne transite en clair ; le `token_hash` du magic link est à usage unique et expire vite.

### Flux nominal

1. `LoginPage` : clic sur « Connexion Icam » → navigation vers `<VITE_CAS_AUTH_URL>/login`.
2. Edge Function `cas-auth`, route `/login` : 302 vers `<CAS_BASE_URL>/login?service=<URL de /callback>`.
3. L'utilisateur s'authentifie sur le CAS → 302 vers `<cas-auth>/callback?ticket=ST-…`.
4. Route `/callback` : appel serveur de `<CAS_BASE_URL>/p3/serviceValidate?service=…&ticket=…`, parsing de la réponse XML (succès → identifiant + attributs ; échec → code d'erreur CAS).
5. Identité : email = attribut `mail` ou `email` de la réponse CAS (obligatoire — erreur explicite sinon) ; `full_name` = attribut `displayName`/`cn` si présent, sinon dérivé de la partie locale de l'email (`prenom.nom` → « Prenom Nom »).
6. Si aucun utilisateur Supabase n'a cet email : `auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name } })` — le trigger existant crée le profil (rôle étudiant par défaut).
7. `auth.admin.generateLink({ type: 'magiclink', email })` → extraction de `hashed_token`.
8. 302 vers `<APP_URL>/auth/cas?token_hash=<hashed_token>`.
9. Front, route `/auth/cas` : `supabase.auth.verifyOtp({ type: 'email', token_hash })` → session posée, `onAuthStateChange` de `useAuth` fait le reste → redirection vers `/`.

## Composants

### Edge Function `icamtrack/supabase/functions/cas-auth/`

- `index.ts` : routing `/login` et `/callback`, client Supabase `service_role`, redirections.
- `cas.ts` : fonctions pures — `parseServiceValidateResponse(xml)` (regex sur le XML CAS 3.0, sans dépendance) et `fullNameFromEmail(email)`.
- Déployée avec `--no-verify-jwt` (le CAS redirige un navigateur sans header Authorization).
- Secrets : `CAS_BASE_URL` (URL du CAS vue par le **navigateur** — ex. `http://localhost:3005/cas` en local, `https://cas.icam.fr/cas` en prod), `CAS_INTERNAL_URL` (optionnel — URL du CAS vue par la **fonction** pour `serviceValidate`, défaut `CAS_BASE_URL` ; en local `http://host.docker.internal:3005/cas` car `functions serve` tourne dans Docker), `APP_URL` (ex. `http://localhost:5173`). `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont fournis automatiquement en cloud, via fichier d'env en local.

### Front

- `LoginPage.tsx` : bouton « Connexion Icam » au-dessus du formulaire, affiché seulement si `import.meta.env.VITE_CAS_AUTH_URL` est défini (feature flag). Affiche aussi le message d'erreur si `?cas_error=<code>` est présent dans l'URL.
- `src/pages/CasCallbackPage.tsx` : route `/auth/cas` — lit `token_hash`, appelle `verifyOtp`, affiche un état de chargement, redirige vers `/` en succès et `/login?cas_error=session` en échec.
- Route ajoutée dans le routeur existant, hors garde d'authentification.

### Mock CAS `icamtrack/scripts/mock-cas.mjs`

Serveur Node sans dépendance (module `http`), port 3005 :

- `GET /cas/login?service=…` : page HTML minimale avec un champ email (pas de mot de passe — c'est un mock) ; à la soumission, génère un ticket `ST-<aléatoire>` mémorisé en RAM avec l'email, puis 302 vers `service?ticket=…`.
- `GET /cas/p3/serviceValidate?ticket=…&service=…` : si le ticket existe (usage unique), renvoie le XML CAS 3.0 `authenticationSuccess` avec `<cas:user>` et l'attribut `<cas:mail>` ; sinon `authenticationFailure code="INVALID_TICKET"`.

## Gestion d'erreur

Tous les échecs de `/callback` redirigent vers `<APP_URL>/login?cas_error=<code>` — codes : `ticket` (validation CAS échouée), `email` (attribut email absent), `session` (échec createUser/generateLink/verifyOtp). `LoginPage` affiche un message en français par code. Aucune stack technique n'est exposée au navigateur ; le détail part dans les logs de la fonction.

## Démo locale (mode d'emploi cible)

1. `node scripts/mock-cas.mjs` (terminal 1).
2. La fonction, exécutée avec Deno (terminal 2) — `supabase functions serve` exigerait la stack locale complète, donc on lance directement `deno run --allow-net --allow-env supabase/functions/cas-auth/index.ts` (port 8000) avec les variables de `supabase/functions/.env.cas.local` : `SUPABASE_URL`/`SERVICE_ROLE_KEY` du projet cloud, `CAS_BASE_URL`/`CAS_INTERNAL_URL` vers le mock, `APP_URL=http://localhost:5173`. Ce fichier contient la clé service role ; il est déjà couvert par la règle `*.local` du `.gitignore`, et un `.env.cas.local.example` versionné le documente.
3. `VITE_CAS_AUTH_URL=http://127.0.0.1:54321/functions/v1/cas-auth npm run dev` (terminal 3).
4. Sur la page de login : « Connexion Icam » → mock CAS → saisie d'un email → retour connecté dans IcamTrack.

Passage au vrai CAS : déployer la fonction, définir les secrets `CAS_BASE_URL=https://cas.icam.fr/cas` et `APP_URL=<URL de prod>`, définir `VITE_CAS_AUTH_URL=<URL cloud de la fonction>` au build, et faire enregistrer l'URL de `/callback` par la DSI.

## Tests

- `supabase/functions/cas-auth/cas.ts` n'utilise aucune API Deno (fonctions pures, TypeScript standard) : il est donc importable tel quel par Vitest. Un fichier `src/lib/casParsing.test.ts` l'importe par chemin relatif et couvre : parsing XML succès / échec / attribut email absent, et dérivation du nom depuis l'email. Une seule source, pas de duplication.
- `LoginPage.test.tsx` : le bouton apparaît si `VITE_CAS_AUTH_URL` est défini, le message `cas_error` s'affiche.
- Flux complet : E2E manuel avec le mock (procédure ci-dessus), critère de succès = session ouverte avec le bon email et profil créé.

## Critères de validation

1. Tests Vitest verts (parsing CAS + LoginPage).
2. Démo locale complète : connexion via mock CAS avec un email inédit → compte + profil créés, session ouverte, catalogue accessible.
3. Reconnexion avec le même email → même compte (pas de doublon).
4. Ticket réutilisé ou invalide → retour sur `/login` avec message d'erreur en français.
5. Sans `VITE_CAS_AUTH_URL`, la page de login est strictement identique à aujourd'hui.
