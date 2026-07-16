# Conteneurisation Docker d'IcamTrack

**Date :** 2026-07-16
**Statut :** validé

## Objectif

Permettre de lancer l'application IcamTrack (SPA Vite/React connectée au Supabase cloud) avec un simple `docker compose up`, sans installer Node.js sur la machine hôte. Cas d'usage : démo, soutenance, correction du projet.

Hors périmètre : conteneurisation de Supabase (la base reste sur le cloud `*.supabase.co`), déploiement production sur registre, environnement de dev avec hot-reload.

## Architecture retenue

Dockerfile multi-stage : build du bundle statique dans un conteneur Node, puis service du résultat par nginx. Un seul service dans docker compose.

Les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` sont **intégrées au bundle au moment du build** (comportement Vite standard). Elles sont donc passées en *build args*, interpolées par docker compose depuis `.env.local` (fichier déjà présent, non versionné) grâce au flag `--env-file .env.local` : la commande de lancement est `docker compose --env-file .env.local up --build`. La clé anon Supabase est publique par conception (protégée par RLS), son intégration au bundle est acceptable.

## Fichiers créés / modifiés

Tous dans `icamtrack/` :

- **`Dockerfile`**
  - Étape `build` : `node:22-alpine`, copie `package*.json`, `npm ci`, copie du reste des sources, `ARG VITE_SUPABASE_URL` / `ARG VITE_SUPABASE_ANON_KEY` exportés en env, échec explicite (`RUN test -n ...`) si l'un des deux manque, puis `npm run build`.
  - Étape finale : `nginx:alpine`, copie de `dist/` vers `/usr/share/nginx/html` et de `nginx.conf` vers `/etc/nginx/conf.d/default.conf`. Expose le port 80.
- **`nginx.conf`** : bloc `server` minimal — `try_files $uri $uri/ /index.html` (fallback SPA pour React Router), gzip activé, cache long sur `/assets/` (fichiers fingerprintés par Vite).
- **`docker-compose.yml`** : service unique `icamtrack`, `build.args` référençant `${VITE_SUPABASE_URL}` et `${VITE_SUPABASE_ANON_KEY}` (fournis par `--env-file .env.local`), port `8080:80`.
- **`.dockerignore`** : `node_modules`, `dist`, `.env*`, `supabase/.temp`.
- **`README.md`** (racine du repo) : section « Lancement avec Docker » — prérequis Docker Desktop + `.env.local`, puis `docker compose --env-file .env.local up --build` et ouverture de `http://localhost:8080`.

## Gestion d'erreur

- Variables Supabase absentes → le build Docker échoue avec un message clair, plutôt qu'une app qui démarre et crashe au runtime.
- Rechargement d'une route profonde (`/catalogue`, `/admin/materiel`…) → servi par le fallback `index.html`, pas de 404 nginx.

## Validation

1. `docker compose --env-file .env.local up --build` depuis `icamtrack/` termine sans erreur.
2. `http://localhost:8080` sert l'app et la connexion Supabase fonctionne.
3. Un `curl` sur une route profonde renvoie 200 avec `index.html` (fallback SPA).
4. Les tests existants (`npm run test`) ne sont pas affectés (aucun code applicatif modifié).
