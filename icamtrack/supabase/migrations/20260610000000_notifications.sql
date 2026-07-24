-- Notifications in-app et abonnements Web Push.
-- Ces tables avaient été créées hors migration ; elles sont ajoutées ici pour
-- que la base soit reproductible à 100 % depuis les migrations.
-- Les instructions sont idempotentes (safe sur une base neuve comme existante).

-- Horodatage du dernier rappel de retard envoyé (utilisé par process-overdue-loans
-- pour ne pas relancer plusieurs fois le même emprunt en retard).
alter table loan_requests add column if not exists overdue_notified_at timestamptz;

-- Notifications (alimente la cloche in-app, le web push et l'e-mail)
create table if not exists notifications (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  read       boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on notifications (user_id, created_at desc);

-- Abonnements Web Push (VAPID)
create table if not exists push_subscriptions (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  endpoint     text not null unique,
  subscription jsonb not null,
  created_at   timestamptz not null default now()
);

-- RLS : chaque utilisateur ne voit et ne gère que ses propres lignes.
-- Les insertions de notifications se font côté serveur (Edge Functions,
-- clé de service), qui contourne la RLS : pas de politique INSERT côté client.
alter table notifications      enable row level security;
alter table push_subscriptions enable row level security;

drop policy if exists "read own notifications" on notifications;
create policy "read own notifications" on notifications
  for select using (user_id = auth.uid());

drop policy if exists "update own notifications" on notifications;
create policy "update own notifications" on notifications
  for update using (user_id = auth.uid());

drop policy if exists "manage own subscriptions" on push_subscriptions;
create policy "manage own subscriptions" on push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
