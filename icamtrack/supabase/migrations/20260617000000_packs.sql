-- Packs (bundles de catégories prédéfinis)
create table packs (
  id          uuid primary key default uuid_generate_v4(),
  name        text not null,
  description text,
  created_at  timestamptz not null default now()
);

-- Items d'un pack (chaque ligne référence un produit précis)
create table pack_items (
  id           uuid primary key default uuid_generate_v4(),
  pack_id      uuid not null references packs(id) on delete cascade,
  equipment_id uuid not null references equipment(id) on delete cascade,
  quantity     int  not null default 1 check (quantity > 0),
  unique (pack_id, equipment_id)
);

-- RLS
alter table packs      enable row level security;
alter table pack_items enable row level security;

create policy "read_packs"         on packs      for select using (auth.uid() is not null);
create policy "admin_manage_packs" on packs      for all    using (is_admin());

create policy "read_pack_items"         on pack_items for select using (auth.uid() is not null);
create policy "admin_manage_pack_items" on pack_items for all    using (is_admin());
