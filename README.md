# IcamTrack

Equipment lending platform for the computer-science department at ICAM: catalogue, lending
requests, admin approval, QR-code pickup and return, dashboards and notifications.

**Stack:** React 19 + TypeScript + Vite · Tailwind CSS v4 · TanStack Query · Supabase (Auth,
PostgreSQL, Edge Functions) · Web Push · ICAM single sign-on (CAS) · Docker

Team project (4 people) run as 8 weekly Scrum sprints — I was the lead web developer: frontend
architecture, design system, components, pages and hooks. The agile backlog is in
[`docs/backlog.md`](docs/backlog.md) and the project report in [`docs/rapport-projet.pdf`](docs/rapport-projet.pdf).

> The full documentation below is in French, as the project was delivered at a French
> engineering school.

---


**Stack :** React 19 + TypeScript + Vite · Tailwind CSS v4 · TanStack Query · Supabase (Auth,
PostgreSQL, Edge Functions) · Web Push · connexion Icam (CAS).

Ce README explique comment installer et lancer l'application sur n'importe quelle machine. Lisez
la section 1, puis choisissez votre chemin :

- **Juste lancer l'application** (le plus rapide) : sections 2, 3, 4.
- **Sans installer Node** : Docker (section 5).
- **Montrer la connexion Icam** : faux CAS en local (6.2) ou vrai CAS (6.3).
- **Recréer votre propre base de données** : section 7.

---

## 1. Ce dont vous avez besoin

| Outil | Obligatoire ? | À quoi ça sert | Installation |
|-------|---------------|----------------|--------------|
| [Node.js](https://nodejs.org/) **≥ 20.19** (avec npm) | Oui (sauf si Docker) | Lancer et construire l'application | Installeur officiel, ou `brew install node`, ou [nvm](https://github.com/nvm-sh/nvm) |
| [Git](https://git-scm.com/) | Oui | Récupérer le code | `brew install git` (macOS) · `apt install git` (Linux) · `winget install Git.Git` (Windows) |
| [Docker](https://www.docker.com/products/docker-desktop/) | Non | Lancer l'application sans installer Node | Docker Desktop |
| [Supabase CLI](https://supabase.com/docs/guides/cli) | Non | Recréer la base de données de zéro | `brew install supabase/tap/supabase` · `scoop install supabase` |
| [Deno](https://deno.land/) | Non | Faire tourner la connexion CAS en local | `brew install deno` |
| Un compte [Supabase](https://supabase.com) | Non | Seulement si vous recréez le backend | Gratuit |

En résumé : pour **juste lancer l'application**, il suffit de Node et Git (ou seulement Docker).
Le reste est optionnel selon ce que vous voulez faire.

---

## 2. Récupérer le projet

```bash
git clone https://github.com/Bapt-M/ProjetInfo_SNI3.git
cd ProjetInfo_SNI3/icamtrack
npm install
```

Toutes les commandes qui suivent se lancent depuis le dossier `icamtrack/`.

---

## 3. Configurer les variables d'environnement

Créez le fichier **`icamtrack/.env.local`** (il n'est pas versionné) :

```bash
VITE_SUPABASE_URL=https://<ref-du-projet>.supabase.co
VITE_SUPABASE_ANON_KEY=<clé anon / publishable du projet>
VITE_VAPID_PUBLIC_KEY=<clé publique VAPID>   # optionnel, pour les notifications push
```

Où trouver ces valeurs :

- **Projet existant de l'équipe** : demandez l'URL et la clé anon à un membre. Elles sont aussi
  visibles dans le dashboard Supabase, section *Settings → API*. La clé anon est publique par
  conception (les données restent protégées par la sécurité RLS). Ne partagez jamais la clé de
  service (`service_role`).
- **Nouveau backend** : voir la section 7.

---

## 4. Lancer l'application (le plus simple)

```bash
cd icamtrack
npm run dev
```

Ouvrez **http://localhost:5173**, puis connectez-vous avec un compte de démonstration (section 8)
en utilisant le formulaire e-mail / mot de passe.

C'est tout ce qu'il faut pour utiliser l'application. Les sections suivantes couvrent Docker, la
connexion Icam et la recréation de la base.

---

## 5. Lancer avec Docker (sans installer Node)

Prérequis : Docker Desktop et le fichier `icamtrack/.env.local` (section 3).

```bash
cd icamtrack
docker compose --env-file .env.local up --build
```

Ouvrez **http://localhost:8080**. Les variables `VITE_*` sont intégrées à l'image au moment du
build : si vous modifiez `.env.local`, relancez avec `--build`.

---

## 6. La connexion : trois modes

### 6.1 E-mail / mot de passe (par défaut, fonctionne partout)

Aucune configuration. Utilisez les comptes de démonstration (section 8). C'est le mode à utiliser
pour tester l'application rapidement.

### 6.2 Faux CAS en local (démonstration du SSO Icam)

La connexion Icam réelle (`cas.icam.fr`) exige que la DSI de l'Icam enregistre l'URL de
l'application. En attendant, un **faux serveur CAS local** reproduit exactement le même parcours,
pour la démonstration et le développement.

Le système se compose de trois éléments :

1. **`scripts/mock-cas.mjs`** : un faux portail CAS (comme `cas.icam.fr`) qui tourne sur le port 3005.
2. **La fonction `cas-auth`** exécutée en local avec Deno (port 8000) : c'est le pont qui valide le
   ticket CAS et ouvre une session Supabase.
3. **Le frontend** lancé avec la variable `VITE_CAS_AUTH_URL` qui pointe vers ce pont, ce qui fait
   apparaître le bouton « Connexion Icam (SSO) » sur la page de connexion.

Prérequis : Deno et le fichier `supabase/functions/.env.cas.local` (copiez l'exemple et remplissez
les clés) :

```bash
cd icamtrack
cp supabase/functions/.env.cas.local.example supabase/functions/.env.cas.local
# éditez ce fichier : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (dashboard → Settings → API),
# CAS_BASE_URL=http://localhost:3005/cas, APP_URL=http://localhost:5173
```

Puis lancez les trois processus, dans trois terminaux :

```bash
# Terminal 1 : le faux portail CAS
node scripts/mock-cas.mjs

# Terminal 2 : le pont cas-auth (Deno)
set -a; source supabase/functions/.env.cas.local; set +a
CAS_INTERNAL_URL=http://localhost:3005/cas \
  deno run --allow-net --allow-env supabase/functions/cas-auth/index.ts

# Terminal 3 : le frontend avec le bouton SSO activé
VITE_CAS_AUTH_URL=http://localhost:8000 npm run dev
```

Sur `http://localhost:5173/login`, cliquez sur « Connexion Icam (SSO) », saisissez un e-mail dans
le faux portail, et vous êtes connecté. Le compte est créé automatiquement s'il n'existe pas.

### 6.3 Le vrai CAS Icam

Une fois que la DSI a enregistré l'application, la bascule ne demande aucun changement de code :

1. Déployer la fonction : `supabase functions deploy cas-auth --no-verify-jwt`.
2. Définir les secrets côté Supabase :
   ```bash
   supabase secrets set CAS_BASE_URL=https://cas.icam.fr/cas APP_URL=https://<url-de-prod>
   ```
   (`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont fournis automatiquement en production.)
3. Construire le frontend avec `VITE_CAS_AUTH_URL=<url-cloud-de-la-fonction>`.
4. Demander à la DSI d'enregistrer l'URL de retour `…/functions/v1/cas-auth/callback` dans le CAS.

---

## 7. Recréer le backend Supabase de zéro

À faire uniquement si vous voulez votre propre base au lieu de celle de l'équipe. La base est
**reproductible à 100 %** depuis les migrations.

```bash
cd icamtrack

# 1. Créer un projet vide sur https://supabase.com/dashboard, puis le lier
supabase login
supabase link --project-ref <ref-du-nouveau-projet>

# 2. Créer tout le schéma (tables, énums, RLS, triggers) à partir des migrations
supabase db push

# 3. Charger les données de démonstration
#    Copiez/exécutez le contenu de supabase/seed.sql dans le SQL Editor du dashboard

# 4. Déployer les Edge Functions
for fn in create-loan-request accept-loan-request pickup-loan-request return-loan-request \
          reject-loan-request update-due-date process-overdue-loans; do
  supabase functions deploy $fn
done
supabase functions deploy cas-auth --no-verify-jwt   # seulement pour la connexion CAS
```

Reportez ensuite l'URL et la clé anon du nouveau projet dans `icamtrack/.env.local` (section 3).

### Secrets des Edge Functions (optionnel : push et relances de retard)

```bash
npx web-push generate-vapid-keys        # génère une paire de clés VAPID

supabase secrets set \
  VAPID_PUBLIC_KEY=<clé publique> \
  VAPID_PRIVATE_KEY=<clé privée> \
  VAPID_SUBJECT=mailto:contact@exemple.fr \
  CRON_SECRET=<chaîne aléatoire>         # protège l'appel planifié de process-overdue-loans
# facultatif, envoi d'e-mails de relance :
supabase secrets set RESEND_API_KEY=<clé> RESEND_FROM="IcamTrack <noreply@exemple.fr>"
```

La clé publique VAPID doit aussi être mise dans `VITE_VAPID_PUBLIC_KEY` côté frontend (section 3).

### Premier compte administrateur

Créez un compte depuis l'application, puis promouvez-le dans le SQL Editor :

```sql
update profiles set role = 'admin' where email = 'prenom.nom@2028.icam.fr';
```

---

## 8. Comptes de démonstration

Sur le projet de l'équipe, mot de passe **`icam2028`** pour tous :

| Compte | Rôle |
|--------|------|
| `admin_test@icam.fr` | Administrateur |
| `eva.grathwohl@2028.icam.fr` | Étudiant |
| `noe.weinum@2028.icam.fr` | Étudiant |

---

## 9. Commandes utiles

| Commande (depuis `icamtrack/`) | Effet |
|--------------------------------|-------|
| `npm run dev` | Lance l'application en développement (port 5173) |
| `npm run build` | Vérifie les types et construit la version de production dans `dist/` |
| `npm run preview` | Sert le build de production en local |
| `npm test` | Lance la suite de tests (Vitest) |
| `npm run lint` | Vérifie le code avec ESLint |
| `docker compose --env-file .env.local up --build` | Lance l'application via Docker (port 8080) |

---

## 10. Structure du dépôt

```
ProjetInfo_SNI3/
├── icamtrack/                  # Application web
│   ├── src/
│   │   ├── pages/              #   Pages étudiant (student/) et admin (admin/)
│   │   ├── components/         #   Composants réutilisables
│   │   ├── hooks/              #   Hooks TanStack Query (données Supabase)
│   │   └── lib/                #   Client Supabase, types, logique pure testée
│   ├── supabase/
│   │   ├── migrations/         #   Schéma SQL versionné (base reproductible à 100 %)
│   │   ├── seed.sql            #   Données de démonstration
│   │   └── functions/          #   Edge Functions (Deno) + modules partagés
│   ├── scripts/mock-cas.mjs    #   Faux portail CAS pour la démo locale
│   ├── Dockerfile              #   Build multi-étapes (Node puis nginx)
│   └── docker-compose.yml
└── docs/                       # Rapport technique, backlog, guides, spécifications
```

---

## 11. Dépannage

- **Page blanche ou erreur au login** : vérifiez `icamtrack/.env.local` (URL et clé anon), puis
  relancez `npm run dev` (Vite ne recharge pas les `.env` à chaud).
- **Node trop ancien** : `node --version` doit afficher **≥ 20.19**. Mettez à jour via nvm ou
  l'installeur officiel.
- **Le bouton « Connexion Icam » n'apparaît pas** : c'est normal sans la variable
  `VITE_CAS_AUTH_URL` (section 6.2). Le login e-mail / mot de passe fonctionne toujours.
- **`supabase db push` échoue** : vérifiez que le projet est bien lié (`supabase link`) et que
  vous êtes dans `icamtrack/`.
- **Les demandes d'emprunt échouent** : les Edge Functions ne sont probablement pas déployées
  (section 7).
- **Docker : l'application ne démarre pas** : le build échoue avec un message clair si les
  variables Supabase manquent. Vérifiez `.env.local` et l'option `--env-file .env.local`.
