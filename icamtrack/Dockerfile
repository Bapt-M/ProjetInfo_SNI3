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
