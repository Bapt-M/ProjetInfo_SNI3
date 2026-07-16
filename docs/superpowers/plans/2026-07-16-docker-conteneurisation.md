# Conteneurisation Docker d'IcamTrack — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lancer IcamTrack (SPA Vite/React sur Supabase cloud) via `docker compose --env-file .env.local up --build`, sans Node sur l'hôte.

**Architecture:** Dockerfile multi-stage dans `icamtrack/` : build du bundle dans `node:22-alpine`, service du statique par `nginx:1.27-alpine` avec fallback SPA. Un seul service compose, variables `VITE_*` passées en build args interpolés depuis `.env.local`.

**Tech Stack:** Docker, docker compose v2, nginx, Node 22 (build uniquement).

**Spec :** `docs/superpowers/specs/2026-07-16-docker-conteneurisation-design.md`

## Global Constraints

- Tous les nouveaux fichiers vivent dans `icamtrack/` (contexte de build = ce dossier).
- Node ≥ 20.19 requis par le projet → image de build `node:22-alpine`.
- Variables obligatoires au build : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (échec explicite si absentes). Optionnelle : `VITE_VAPID_PUBLIC_KEY` (défaut vide).
- `.env.local` n'est jamais copié dans l'image (exclu par `.dockerignore`).
- Port hôte : **8080**.
- `public/sw.js` (service worker) doit être servi avec `Cache-Control: no-cache` ; les `/assets/` fingerprintés avec cache long.

---

### Task 1: Dockerfile multi-stage + nginx.conf + .dockerignore

**Files:**
- Create: `icamtrack/.dockerignore`
- Create: `icamtrack/nginx.conf`
- Create: `icamtrack/Dockerfile`

**Interfaces:**
- Consumes: `icamtrack/package.json` (script `build` = `tsc -b && vite build`, sortie dans `dist/`), `icamtrack/package-lock.json` (pour `npm ci`).
- Produces: une image Docker construisible avec `docker build --build-arg VITE_SUPABASE_URL=... --build-arg VITE_SUPABASE_ANON_KEY=... .` qui sert l'app sur le port 80 interne. Task 2 référence ce Dockerfile via `build.context: .`.

- [ ] **Step 1: Créer `.dockerignore`**

```
node_modules
dist
.env
.env.*
supabase/.temp
docs
```

- [ ] **Step 2: Créer `nginx.conf`**

```nginx
server {
  listen 80;
  server_name _;
  root /usr/share/nginx/html;
  index index.html;

  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml;

  # Assets fingerprintés par Vite : cache long
  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }

  # Service worker : toujours revalidé, sinon les mises à jour push cassent
  location = /sw.js {
    add_header Cache-Control "no-cache";
  }

  # Fallback SPA pour React Router
  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

- [ ] **Step 3: Créer `Dockerfile`**

```dockerfile
# Étape 1 : build du bundle statique
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_VAPID_PUBLIC_KEY=""

RUN test -n "$VITE_SUPABASE_URL" || \
  (echo "ERREUR : build-arg VITE_SUPABASE_URL manquant (voir README, section Docker)" && exit 1)
RUN test -n "$VITE_SUPABASE_ANON_KEY" || \
  (echo "ERREUR : build-arg VITE_SUPABASE_ANON_KEY manquant (voir README, section Docker)" && exit 1)

ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_VAPID_PUBLIC_KEY=$VITE_VAPID_PUBLIC_KEY

RUN npm run build

# Étape 2 : service du statique par nginx
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

- [ ] **Step 4: Vérifier que le build échoue sans variables (garde-fou)**

Run (depuis `icamtrack/`) :
```bash
docker build -t icamtrack-test-novars . 2>&1 | tail -5
```
Expected: échec avec le message `ERREUR : build-arg VITE_SUPABASE_URL manquant`.

- [ ] **Step 5: Vérifier que le build passe avec les variables**

Run (depuis `icamtrack/`) :
```bash
export $(grep -v '^#' .env.local | xargs)
docker build -t icamtrack:local \
  --build-arg VITE_SUPABASE_URL="$VITE_SUPABASE_URL" \
  --build-arg VITE_SUPABASE_ANON_KEY="$VITE_SUPABASE_ANON_KEY" \
  --build-arg VITE_VAPID_PUBLIC_KEY="$VITE_VAPID_PUBLIC_KEY" \
  .
```
Expected: build OK (le stage Node exécute `tsc -b && vite build` sans erreur, image finale nginx créée).

- [ ] **Step 6: Commit**

```bash
git add icamtrack/Dockerfile icamtrack/nginx.conf icamtrack/.dockerignore
git commit -m "feat: Dockerfile multi-stage nginx pour IcamTrack"
```

---

### Task 2: docker-compose.yml

**Files:**
- Create: `icamtrack/docker-compose.yml`

**Interfaces:**
- Consumes: le `Dockerfile` de Task 1 (build args `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`) ; `.env.local` fourni au CLI via `--env-file`.
- Produces: la commande de lancement documentée en Task 3 : `docker compose --env-file .env.local up --build` → app sur `http://localhost:8080`.

- [ ] **Step 1: Créer `docker-compose.yml`**

```yaml
services:
  icamtrack:
    build:
      context: .
      args:
        VITE_SUPABASE_URL: ${VITE_SUPABASE_URL}
        VITE_SUPABASE_ANON_KEY: ${VITE_SUPABASE_ANON_KEY}
        VITE_VAPID_PUBLIC_KEY: ${VITE_VAPID_PUBLIC_KEY:-}
    image: icamtrack:latest
    ports:
      - "8080:80"
    restart: unless-stopped
```

- [ ] **Step 2: Vérifier l'interpolation des variables**

Run (depuis `icamtrack/`) :
```bash
docker compose --env-file .env.local config | grep -A4 args
```
Expected: les trois args affichés avec les vraies valeurs de `.env.local` (pas de chaîne vide pour les deux variables Supabase).

- [ ] **Step 3: Commit**

```bash
git add icamtrack/docker-compose.yml
git commit -m "feat: docker compose pour lancer IcamTrack conteneurisé"
```

---

### Task 3: Validation de bout en bout + section README

**Files:**
- Modify: `README.md` (racine du repo — insérer la section Docker après la section « 5. Lancer l'application », avant « Autres commandes »)

**Interfaces:**
- Consumes: `docker-compose.yml` de Task 2, image de Task 1.
- Produces: application vérifiée sur `http://localhost:8080` + documentation utilisateur.

- [ ] **Step 1: Lancer la stack**

Run (depuis `icamtrack/`) :
```bash
docker compose --env-file .env.local up --build -d
```
Expected: build puis conteneur `icamtrack` en état `running`.

- [ ] **Step 2: Vérifier la racine et le fallback SPA**

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/catalogue
curl -s http://localhost:8080/catalogue | grep -o '<div id="root">'
curl -s -I http://localhost:8080/sw.js | grep -i cache-control
```
Expected: `200`, `200`, `<div id="root">`, `Cache-Control: no-cache`.

- [ ] **Step 3: Vérification navigateur (connexion Supabase)**

Ouvrir `http://localhost:8080`, se connecter avec un compte de démo, vérifier que le catalogue charge (donc que les variables Supabase sont bien dans le bundle).

- [ ] **Step 4: Arrêter la stack**

```bash
docker compose down
```
Expected: conteneur arrêté et supprimé.

- [ ] **Step 5: Ajouter la section Docker au README racine**

Insérer après la section « 5. Lancer l'application » (avant « ### Autres commandes ») :

```markdown
### Lancement avec Docker (alternative sans Node)

Prérequis : [Docker Desktop](https://www.docker.com/products/docker-desktop/) et le fichier `icamtrack/.env.local` (étape 3).

```bash
cd icamtrack
docker compose --env-file .env.local up --build
```

Ouvrir **http://localhost:8080**. Les variables `VITE_*` sont intégrées au bundle au moment du build : après modification de `.env.local`, relancer avec `--build`.
```

- [ ] **Step 6: Commit**

```bash
git add README.md
git commit -m "docs: lancement avec Docker dans le README"
```
