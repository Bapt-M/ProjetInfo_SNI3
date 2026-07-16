# IcamTrack

Application de gestion des emprunts de matériel du département informatique de l'ICAM : catalogue, demandes d'emprunt, validation admin, retours, dashboards et notifications.

**Stack :** React 19 + TypeScript + Vite · Tailwind CSS v4 · TanStack Query · Supabase (Auth, PostgreSQL, Edge Functions) · Web Push

---

## 1. Prérequis à installer

| Outil | Version | Installation |
|-------|---------|--------------|
| [Git](https://git-scm.com/downloads) | récente | `winget install Git.Git` (Windows) · `brew install git` (macOS) · `apt install git` (Linux) |
| [Node.js](https://nodejs.org/) (inclut npm) | **≥ 20.19** (LTS recommandée) | Installeur officiel, ou `brew install node`, ou [nvm](https://github.com/nvm-sh/nvm) |
| [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) | récente | `brew install supabase/tap/supabase` (macOS/Linux) · `scoop install supabase` (Windows) |
| Un compte [Supabase](https://supabase.com) | — | Gratuit, nécessaire seulement pour créer/administrer le backend |

> La CLI Supabase n'est nécessaire que pour appliquer les migrations et déployer les Edge Functions. Pour simplement lancer le frontend sur un backend déjà en place, **Node.js suffit**.

## 2. Cloner et installer

```bash
git clone https://github.com/Bapt-M/ProjetInfo_SNI3.git
cd ProjetInfo_SNI3/icamtrack
npm install
```

## 3. Configurer les variables d'environnement

Créer le fichier `icamtrack/.env.local` (il n'est pas versionné) :

```bash
VITE_SUPABASE_URL=https://<ref-du-projet>.supabase.co
VITE_SUPABASE_ANON_KEY=<clé anon/publishable du projet>
VITE_VAPID_PUBLIC_KEY=<clé publique VAPID>   # optionnel — notifications push
```

- **Projet existant de l'équipe** : demander ces valeurs à un membre (elles sont visibles dans le dashboard Supabase → *Settings → API*).
- **Nouveau backend** : voir l'étape 4.

## 4. Créer le backend Supabase (seulement pour un nouveau projet)

Toutes les commandes se lancent depuis `icamtrack/` (la config CLI est dans `icamtrack/supabase/`).

```bash
# 1. Créer un projet vide sur https://supabase.com/dashboard puis lier :
supabase login
supabase link --project-ref <ref-du-projet>

# 2. Appliquer le schéma (tables, enums, RLS, triggers)
supabase db push

# 3. Charger les données de démo (catégories + matériels)
#    → copier/exécuter le contenu de supabase/seed.sql dans le SQL Editor du dashboard

# 4. Déployer les Edge Functions
supabase functions deploy create-loan-request
supabase functions deploy approve-loan-request
supabase functions deploy reject-loan-request
supabase functions deploy close-loan
supabase functions deploy process-overdue-loans
```

### Secrets des Edge Functions (optionnel — push & relances)

Les fonctions accèdent automatiquement à `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`. Pour activer les notifications push et les relances de retard :

```bash
npx web-push generate-vapid-keys   # génère la paire de clés VAPID

supabase secrets set \
  VAPID_PUBLIC_KEY=<clé publique> \
  VAPID_PRIVATE_KEY=<clé privée> \
  VAPID_SUBJECT=mailto:contact@exemple.fr \
  CRON_SECRET=<chaîne aléatoire>          # protège l'appel planifié de process-overdue-loans
# facultatif, envoi d'emails de relance :
supabase secrets set RESEND_API_KEY=<clé> RESEND_FROM="ICAMTrack <noreply@exemple.fr>"
```

La clé publique VAPID doit aussi être mise dans `VITE_VAPID_PUBLIC_KEY` côté frontend (étape 3).

### Premier compte admin

Créer un compte depuis l'application (page de connexion → créer un compte), puis le promouvoir dans le SQL Editor :

```sql
update profiles set role = 'admin' where email = 'prenom.nom@2028.icam.fr';
```

## 5. Lancer l'application

```bash
cd icamtrack
npm run dev
```

Ouvrir **http://localhost:5173** — connexion avec un compte étudiant ou admin.

### Lancement avec Docker (alternative sans Node)

Prérequis : [Docker Desktop](https://www.docker.com/products/docker-desktop/) et le fichier `icamtrack/.env.local` (étape 3).

```bash
cd icamtrack
docker compose --env-file .env.local up --build
```

Ouvrir **http://localhost:8080**. Les variables `VITE_*` sont intégrées au bundle au moment du build : après modification de `.env.local`, relancer avec `--build`.

### Connexion Icam (SSO CAS) — démo locale

Le SSO de l'école (`cas.icam.fr`, protocole CAS) est intégré via l'Edge Function `cas-auth`. Tant que la DSI n'a pas enregistré l'application auprès du CAS, la démo utilise un mock local (prérequis : [Deno](https://deno.land), `brew install deno`) :

```bash
cd icamtrack
cp supabase/functions/.env.cas.local.example supabase/functions/.env.cas.local  # puis remplir les clés

# Terminal 1 — le faux serveur CAS :
node scripts/mock-cas.mjs

# Terminal 2 — l'Edge Function, exécutée avec Deno (port 8000) :
set -a; source supabase/functions/.env.cas.local; set +a
CAS_INTERNAL_URL=http://localhost:3005/cas \
  deno run --allow-net --allow-env supabase/functions/cas-auth/index.ts

# Terminal 3 — le front avec le bouton SSO activé :
VITE_CAS_AUTH_URL=http://localhost:8000 npm run dev
```

Le bouton « Connexion Icam (SSO) » apparaît sur la page de login (il est masqué si `VITE_CAS_AUTH_URL` n'est pas défini). Saisir un email dans le mock CAS crée/connecte le compte correspondant.

Pour basculer sur le vrai CAS : déployer la fonction (`supabase functions deploy cas-auth --no-verify-jwt`), définir les secrets `CAS_BASE_URL=https://cas.icam.fr/cas` et `APP_URL=<URL de l'app>`, pointer `VITE_CAS_AUTH_URL` vers l'URL cloud de la fonction, et faire enregistrer l'URL `…/cas-auth/callback` par la DSI. Zéro changement de code.

### Autres commandes

| Commande | Effet |
|----------|-------|
| `npm test` | Lance la suite de tests (Vitest) |
| `npm run build` | Vérifie les types et construit la version de production dans `dist/` |
| `npm run preview` | Sert le build de production en local |
| `npm run lint` | Vérifie le code avec ESLint |

## Structure du dépôt

```
ProjetInfo_SNI3/
├── icamtrack/                  # Application web (Vite + React + TS)
│   ├── src/
│   │   ├── pages/              #   Pages étudiant (student/) et admin (admin/)
│   │   ├── components/         #   Composants UI réutilisables
│   │   ├── hooks/              #   Hooks TanStack Query (données Supabase)
│   │   └── lib/                #   Client Supabase, types, logique pure testée
│   └── supabase/
│       ├── migrations/         #   Schéma SQL versionné
│       ├── seed.sql            #   Données de démo
│       └── functions/          #   Edge Functions (Deno)
├── docs/                       # Backlog (md + xlsx), specs de design
└── design-preview/             # Maquette HTML statique de l'identité visuelle
```

## Dépannage

- **Page blanche / erreur réseau au login** : vérifier `icamtrack/.env.local` (URL et clé anon), puis relancer `npm run dev` (Vite ne recharge pas les `.env` à chaud).
- **`supabase db push` échoue** : vérifier que le projet est bien lié (`supabase link`) et que vous êtes dans `icamtrack/`.
- **Les demandes d'emprunt échouent** : les Edge Functions ne sont probablement pas déployées (étape 4.4).
- **Node trop ancien** : `node --version` doit afficher ≥ 20.19 ; mettre à jour via nvm ou l'installeur officiel.
