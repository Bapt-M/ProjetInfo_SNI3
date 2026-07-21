# Cycle de vie des demandes avec QR code — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faire passer une demande par `pending → accepted (réservé, QR) → active (retiré) → closed (rendu)`, avec retrait et retour scannés objet par objet.

**Architecture:** Migration (2 valeurs d'énum + `pickup_token`). Trois nouvelles Edge Functions (`accept-loan-request`, `pickup-loan-request`, `return-loan-request`) s'appuyant sur les modules purs existants (`allocate.ts`, `stock.ts`) et un nouveau `fulfillment.ts` testé par Vitest. Front : génération de QR (`qrcode`), scan caméra (`html5-qrcode`) + saisie manuelle, modales Retrait/Retour, page Scanner.

**Tech Stack:** Supabase (Postgres, Edge Functions Deno, Management API), supabase-js v2, React 19, Vitest, `qrcode`, `html5-qrcode`.

**Spec :** `docs/superpowers/specs/2026-07-21-cycle-vie-qr-design.md`
**Branche :** créer `qr-lifecycle` depuis `main`.

## Global Constraints

- Nouveaux états : `loan_status += 'accepted'` ; `equipment_status += 'reserved'`. Un `reserved` n'est ni `available` ni `borrowed`.
- `NotificationType += 'accepted'` (front et `_shared/notify.ts`).
- Codes d'erreur : 403 non-admin ; 400 body/couverture d'items invalide ; 409 mauvais statut de départ ou stock épuisé.
- Aucune écriture partielle si une validation échoue (valider avant d'écrire).
- Modules `_shared/*.ts` sans API Deno (importables par Vitest).
- Vérif locale des fonctions : `deno run --node-modules-dir=none --allow-net --allow-env <fn>/index.ts` (port 8000), avec les variables de `supabase/functions/.env.cas.local` ; tuer `cas-auth` pendant le test et le relancer ensuite. Nettoyer toute donnée de test créée.
- Migration cloud appliquée via la Management API Supabase (`POST /v1/projects/{ref}/database/query`) avec `SUPABASE_ACCESS_TOKEN` ; le fichier de migration est aussi commité pour la reproductibilité. Project ref : `ygwkmxogekfgccleohfd`.
- Déploiement des fonctions : `supabase functions deploy <nom> --project-ref ygwkmxogekfgccleohfd` avec `SUPABASE_ACCESS_TOKEN` exporté.
- Chemins relatifs à `icamtrack/` sauf mention contraire.

---

### Task 1: Migration — énums + `pickup_token`

**Files:**
- Create: `supabase/migrations/20260721000000_qr_lifecycle.sql`

**Interfaces:**
- Produces : valeurs d'énum `accepted`/`reserved` et colonne `loan_requests.pickup_token text` (index unique partiel). Toutes les tâches suivantes en dépendent.

- [ ] **Step 1: Créer le fichier de migration**

```sql
alter type loan_status add value if not exists 'accepted';
alter type equipment_status add value if not exists 'reserved';
alter table loan_requests add column if not exists pickup_token text;
create unique index if not exists loan_requests_pickup_token_key
  on loan_requests (pickup_token) where pickup_token is not null;
```

- [ ] **Step 2: Appliquer sur le projet cloud (Management API, une requête par instruction)**

Exporter le token fourni : `export SUPABASE_ACCESS_TOKEN=<token>`. Puis :

```bash
REF=ygwkmxogekfgccleohfd
q() { curl -s -X POST "https://api.supabase.com/v1/projects/$REF/database/query" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" \
  -d "{\"query\":\"$1\"}"; echo; }
q "alter type loan_status add value if not exists 'accepted'"
q "alter type equipment_status add value if not exists 'reserved'"
q "alter table loan_requests add column if not exists pickup_token text"
q "create unique index if not exists loan_requests_pickup_token_key on loan_requests (pickup_token) where pickup_token is not null"
```

Expected : chaque appel renvoie `[]` (succès sans lignes) ou un objet sans clé `message`/`error`.

- [ ] **Step 3: Vérifier**

```bash
q "select unnest(enum_range(null::loan_status))::text as v"
q "select unnest(enum_range(null::equipment_status))::text as v"
q "select column_name from information_schema.columns where table_name='loan_requests' and column_name='pickup_token'"
```

Expected : `accepted` présent dans loan_status ; `reserved` présent dans equipment_status ; `pickup_token` listé.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260721000000_qr_lifecycle.sql
git commit -m "feat: migration cycle de vie QR (énums accepted/reserved + pickup_token)"
```

---

### Task 2: Module pur `_shared/fulfillment.ts`

**Files:**
- Create: `supabase/functions/_shared/fulfillment.ts`
- Test: `src/lib/fulfillment.test.ts`

**Interfaces:**
- Produces (consommé par Tasks 4 et 5) :

```typescript
export type SplitResult = { ok: true; present: string[]; missing: string[] } | { ok: false; error: string }
export function splitPickup(itemIds: string[], presentIds: string[], missingIds: string[]): SplitResult
export function nextStatusAfterPickup(presentCount: number): 'active' | 'closed'
export type ReturnEntry = { loan_item_id: string; returned: boolean }
export type ReturnValidation = { ok: true } | { ok: false; error: string }
export function validateReturn(itemIds: string[], entries: ReturnEntry[]): ReturnValidation
```

- [ ] **Step 1: Écrire les tests (échec attendu)**

Créer `src/lib/fulfillment.test.ts` :

```typescript
import { splitPickup, nextStatusAfterPickup, validateReturn } from '../../supabase/functions/_shared/fulfillment'

test('splitPickup accepte une couverture exacte', () => {
  expect(splitPickup(['a', 'b', 'c'], ['a', 'b'], ['c'])).toEqual({ ok: true, present: ['a', 'b'], missing: ['c'] })
})

test('splitPickup refuse un objet inconnu', () => {
  const r = splitPickup(['a', 'b'], ['a', 'z'], [])
  expect(r.ok).toBe(false)
})

test('splitPickup refuse un objet en double', () => {
  const r = splitPickup(['a', 'b'], ['a'], ['a'])
  expect(r.ok).toBe(false)
})

test('splitPickup refuse une couverture incomplète', () => {
  const r = splitPickup(['a', 'b', 'c'], ['a'], ['b'])
  expect(r.ok).toBe(false)
})

test('nextStatusAfterPickup : active si au moins un présent', () => {
  expect(nextStatusAfterPickup(2)).toBe('active')
  expect(nextStatusAfterPickup(0)).toBe('closed')
})

test('validateReturn accepte chaque objet une fois', () => {
  expect(validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }, { loan_item_id: 'b', returned: false }])).toEqual({ ok: true })
})

test('validateReturn refuse un doublon', () => {
  const r = validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }, { loan_item_id: 'a', returned: true }])
  expect(r.ok).toBe(false)
})

test('validateReturn refuse une couverture incomplète', () => {
  const r = validateReturn(['a', 'b'], [{ loan_item_id: 'a', returned: true }])
  expect(r.ok).toBe(false)
})
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npm test -- fulfillment`
Expected: FAIL (module introuvable).

- [ ] **Step 3: Implémenter `supabase/functions/_shared/fulfillment.ts`**

```typescript
// Décisions d'état pour le retrait et le retour — module pur, aucune API Deno :
// importé par pickup/return-loan-request et testé par Vitest.

export type SplitResult =
  | { ok: true; present: string[]; missing: string[] }
  | { ok: false; error: string }

export function splitPickup(itemIds: string[], presentIds: string[], missingIds: string[]): SplitResult {
  const all = new Set(itemIds)
  const seen = new Set<string>()
  for (const id of [...presentIds, ...missingIds]) {
    if (!all.has(id)) return { ok: false, error: `Objet inconnu dans la demande : ${id}` }
    if (seen.has(id)) return { ok: false, error: `Objet en double : ${id}` }
    seen.add(id)
  }
  if (seen.size !== all.size) return { ok: false, error: 'Tous les objets doivent être marqués présent ou manquant.' }
  return { ok: true, present: [...presentIds], missing: [...missingIds] }
}

export function nextStatusAfterPickup(presentCount: number): 'active' | 'closed' {
  return presentCount >= 1 ? 'active' : 'closed'
}

export type ReturnEntry = { loan_item_id: string; returned: boolean }
export type ReturnValidation = { ok: true } | { ok: false; error: string }

export function validateReturn(itemIds: string[], entries: ReturnEntry[]): ReturnValidation {
  const all = new Set(itemIds)
  const seen = new Set<string>()
  for (const e of entries) {
    if (!all.has(e.loan_item_id)) return { ok: false, error: `Objet inconnu dans la demande : ${e.loan_item_id}` }
    if (seen.has(e.loan_item_id)) return { ok: false, error: `Objet en double : ${e.loan_item_id}` }
    seen.add(e.loan_item_id)
  }
  if (seen.size !== all.size) return { ok: false, error: 'Chaque objet doit avoir un état de retour.' }
  return { ok: true }
}
```

- [ ] **Step 4: Vérifier que tout passe**

Run: `npm test && npx tsc -b`
Expected: suite complète verte, pas d'erreur TS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/fulfillment.ts src/lib/fulfillment.test.ts
git commit -m "feat: module pur fulfillment (tri retrait / validation retour)"
```

---

### Task 3: `accept-loan-request` (acceptation + réservation + token)

**Files:**
- Create: `supabase/functions/accept-loan-request/index.ts`
- Modify: `supabase/functions/_shared/notify.ts:7` (ajouter `'accepted'` à l'union `type`)

**Interfaces:**
- Consumes : `resolveUnits` (`../_shared/allocate.ts`), `crossesLowStock` (`../_shared/stock.ts`), `notify`/`adminIds` (`../_shared/notify.ts`).
- Produces : POST `{ loan_id }` → `{ success: true }` | 409. Effet : unités `reserved`, `pickup_token` généré, statut `accepted`. Task 8 (front) appelle `accept-loan-request`.

- [ ] **Step 1: Étendre `NotifyPayload` dans `supabase/functions/_shared/notify.ts`**

Remplacer la ligne `type: 'request' | 'overdue' | 'returned' | 'due_date' | 'low_stock'` par :

```typescript
  type: 'request' | 'overdue' | 'returned' | 'due_date' | 'low_stock' | 'accepted'
```

- [ ] **Step 2: Créer `supabase/functions/accept-loan-request/index.ts`**

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify, adminIds } from '../_shared/notify.ts'
import { crossesLowStock } from '../_shared/stock.ts'
import { resolveUnits } from '../_shared/allocate.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id }: { loan_id: string } = await req.json()

    const { data: items } = await supabase
      .from('loan_items')
      .select('id, category_id, equipment_id, category:categories(name)')
      .eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Demande introuvable ou vide' }, 400)

    const categoryIds = [...new Set(items.map(i => i.category_id as string))]
    const { data: units } = await supabase
      .from('equipment').select('id, name, category_id, status').in('category_id', categoryIds)

    const itemRefs = items.map(i => ({
      id: i.id as string,
      category_id: i.category_id as string,
      equipment_id: (i.equipment_id as string | null) ?? null,
      category_name: (i.category as { name?: string } | null)?.name,
    }))
    const result = resolveUnits(itemRefs, units ?? [])
    if (!result.ok) return json({ error: result.error }, 409)

    for (const r of result.resolved) {
      if (r.changed) await supabase.from('loan_items').update({ equipment_id: r.equipment_id }).eq('id', r.loan_item_id)
      await supabase.from('equipment').update({ status: 'reserved' }).eq('id', r.equipment_id)
    }

    const token = crypto.randomUUID()
    await supabase.from('loan_requests').update({ status: 'accepted', pickup_token: token }).eq('id', loan_id)

    // Alerte stock faible : la disponibilité baisse dès la réservation
    const byCategory = new Map<string, number>()
    for (const item of itemRefs) byCategory.set(item.category_id, (byCategory.get(item.category_id) ?? 0) + 1)
    for (const [categoryId, reservedCount] of byCategory) {
      const { count: total } = await supabase.from('equipment')
        .select('*', { count: 'exact', head: true }).eq('category_id', categoryId)
      const { count: available } = await supabase.from('equipment')
        .select('*', { count: 'exact', head: true }).eq('category_id', categoryId).eq('status', 'available')
      if (crossesLowStock((available ?? 0) + reservedCount, available ?? 0, total ?? 0)) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', categoryId).single()
        await notify(supabase, await adminIds(supabase), {
          type: 'low_stock',
          title: `Stock faible : ${cat?.name ?? 'catégorie'}`,
          body: `Il reste ${available ?? 0} matériel(s) disponible(s) sur ${total}.`,
          link: '/admin/materiel',
        })
      }
    }

    const { data: loan } = await supabase.from('loan_requests').select('student_id').eq('id', loan_id).single()
    if (loan?.student_id) {
      await notify(supabase, [loan.student_id as string], {
        type: 'accepted',
        title: 'Demande acceptée',
        body: 'Votre demande est prête : présentez votre QR code pour retirer le matériel.',
        link: '/mes-demandes',
      })
    }

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
```

- [ ] **Step 3: Vérifier en local (Deno)**

Créer une demande de test `pending` via REST (avec `equipment_id` assignés) puis appeler la fonction :

```bash
pkill -f "cas-auth/index.ts"; sleep 1
set -a; source supabase/functions/.env.cas.local; set +a
deno run --node-modules-dir=none --allow-net --allow-env supabase/functions/accept-loan-request/index.ts > /tmp/acc.log 2>&1 &
sleep 8
TOKEN_ADM=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"email":"admin_test@icam.fr","password":"icam2028"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
# Demande de test : 1 unité Souris USB disponible
UNIT=$(curl -s "$SUPABASE_URL/rest/v1/equipment?name=eq.Souris%20USB&status=eq.available&select=id,category_id&limit=1" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY")
UID=$(echo $UNIT | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
CID=$(echo $UNIT | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['category_id'])")
STU=$(curl -s "$SUPABASE_URL/rest/v1/profiles?email=eq.eva.grathwohl@2028.icam.fr&select=id" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
LOAN=$(curl -s -X POST "$SUPABASE_URL/rest/v1/loan_requests" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -H "Prefer: return=representation" -d "{\"student_id\":\"$STU\",\"status\":\"pending\"}" | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
curl -s -X POST "$SUPABASE_URL/rest/v1/loan_items" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN\",\"category_id\":\"$CID\",\"equipment_id\":\"$UID\"}" -o /dev/null
echo "LOAN=$LOAN UNIT=$UID"
curl -s -w '\naccept: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN\"}"
curl -s "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN&select=status,pickup_token" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
curl -s "$SUPABASE_URL/rest/v1/equipment?id=eq.$UID&select=status" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
```

Expected : `accept: 200`, demande `status=accepted` avec un `pickup_token` non nul, unité `status=reserved`. **Garder `$LOAN` et `$UID` pour Task 4.**

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/accept-loan-request/index.ts supabase/functions/_shared/notify.ts
git commit -m "feat: accept-loan-request (réservation + pickup_token + notif)"
```

---

### Task 4: `pickup-loan-request` (retrait scanné)

**Files:**
- Create: `supabase/functions/pickup-loan-request/index.ts`

**Interfaces:**
- Consumes : `splitPickup`, `nextStatusAfterPickup` (`../_shared/fulfillment.ts`), `notify` (`../_shared/notify.ts`).
- Produces : POST `{ loan_id, present_item_ids, missing_item_ids }` → `{ success: true, status }` | 400/409. Task 7 (PickupModal) l'appelle.

- [ ] **Step 1: Créer `supabase/functions/pickup-loan-request/index.ts`**

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'
import { splitPickup, nextStatusAfterPickup } from '../_shared/fulfillment.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id, present_item_ids, missing_item_ids }:
      { loan_id: string; present_item_ids?: string[]; missing_item_ids?: string[] } = await req.json()

    const { data: loan } = await supabase.from('loan_requests')
      .select('id, status, student_id').eq('id', loan_id).single()
    if (!loan || loan.status !== 'accepted') return json({ error: 'Demande non prête au retrait' }, 409)

    const { data: items } = await supabase.from('loan_items')
      .select('id, equipment_id, equipment:equipment(name)').eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Demande vide' }, 400)

    const split = splitPickup(items.map(i => i.id as string), present_item_ids ?? [], missing_item_ids ?? [])
    if (!split.ok) return json({ error: split.error }, 400)

    const presentItems = items.filter(i => split.present.includes(i.id as string))
    const missingItems = items.filter(i => split.missing.includes(i.id as string))

    for (const it of presentItems) {
      if (it.equipment_id) await supabase.from('equipment').update({ status: 'borrowed' }).eq('id', it.equipment_id)
    }
    for (const it of missingItems) {
      if (it.equipment_id) await supabase.from('equipment').update({ status: 'unavailable' }).eq('id', it.equipment_id)
      await supabase.from('loan_items').delete().eq('id', it.id)
    }

    const status = nextStatusAfterPickup(presentItems.length)
    const patch = status === 'closed'
      ? { status, admin_note: 'Aucun objet disponible au retrait', closed_at: new Date().toISOString() }
      : { status }
    await supabase.from('loan_requests').update(patch).eq('id', loan_id)

    const pickedNames = presentItems.map(i => (i.equipment as { name?: string } | null)?.name).filter(Boolean).join(', ')
    const missingNote = missingItems.length ? ` (${missingItems.length} objet(s) manquant(s))` : ''
    await notify(supabase, [loan.student_id as string], {
      type: 'returned',
      title: 'Matériel retiré',
      body: pickedNames ? `Vous avez retiré : ${pickedNames}${missingNote}.` : 'Aucun objet n\'a pu être retiré (tous manquants).',
      link: '/mes-demandes',
    })

    return json({ success: true, status })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
```

- [ ] **Step 2: Vérifier en local — retrait avec un objet présent (la demande de Task 3)**

```bash
pkill -f "accept-loan-request/index.ts"; sleep 1
deno run --node-modules-dir=none --allow-net --allow-env supabase/functions/pickup-loan-request/index.ts > /tmp/pick.log 2>&1 &
sleep 8
ITEM=$(curl -s "$SUPABASE_URL/rest/v1/loan_items?loan_id=eq.$LOAN&select=id" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
curl -s -w '\npickup: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN\",\"present_item_ids\":[\"$ITEM\"],\"missing_item_ids\":[]}"
curl -s "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN&select=status" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
curl -s "$SUPABASE_URL/rest/v1/equipment?id=eq.$UID&select=status" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
```

Expected : `pickup: 200` avec `"status":"active"`, demande `active`, unité `borrowed`. **Garder `$LOAN` et `$UID` pour Task 5.**

- [ ] **Step 3: Vérifier le cas « objet manquant » (nouvelle demande jetable)**

Créer une 2e demande `accepted` d'une unité, appeler pickup avec cette unité en `missing_item_ids`. Attendu : `status:"closed"` (aucun présent), unité `unavailable`, `loan_item` supprimé (`select count` → 0). Puis restaurer l'unité en `available` et supprimer la demande.

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/pickup-loan-request/index.ts
git commit -m "feat: pickup-loan-request (retrait objet par objet, gestion des manquants)"
```

---

### Task 5: `return-loan-request` (retour avec état)

**Files:**
- Create: `supabase/functions/return-loan-request/index.ts`

**Interfaces:**
- Consumes : `validateReturn` (`../_shared/fulfillment.ts`), `notify` (`../_shared/notify.ts`).
- Produces : POST `{ loan_id, items: [{ loan_item_id, quality, returned }] }` → `{ success: true }` | 400/409. Task 8 (ReturnModal) l'appelle.

- [ ] **Step 1: Créer `supabase/functions/return-loan-request/index.ts`**

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'
import { validateReturn } from '../_shared/fulfillment.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const QUALITIES = ['excellent', 'good', 'fair', 'poor', 'damaged']

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id, items: entries }:
      { loan_id: string; items: { loan_item_id: string; quality: string; returned: boolean }[] } = await req.json()

    const { data: loan } = await supabase.from('loan_requests')
      .select('id, status, student_id').eq('id', loan_id).single()
    if (!loan || loan.status !== 'active') return json({ error: 'Emprunt non actif' }, 409)

    const { data: items } = await supabase.from('loan_items')
      .select('id, equipment_id').eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Emprunt vide' }, 400)

    const validation = validateReturn(items.map(i => i.id as string), entries)
    if (!validation.ok) return json({ error: validation.error }, 400)

    const now = new Date().toISOString()
    const byId = new Map(items.map(i => [i.id as string, i]))
    for (const e of entries) {
      const it = byId.get(e.loan_item_id)!
      if (e.returned) {
        const quality = QUALITIES.includes(e.quality) ? e.quality : 'good'
        if (it.equipment_id) await supabase.from('equipment').update({ status: 'available', quality }).eq('id', it.equipment_id)
        await supabase.from('loan_items').update({ returned_at: now }).eq('id', it.id)
      } else {
        if (it.equipment_id) await supabase.from('equipment').update({ status: 'unavailable' }).eq('id', it.equipment_id)
      }
    }

    await supabase.from('loan_requests').update({ status: 'closed', closed_at: now }).eq('id', loan_id)
    await notify(supabase, [loan.student_id as string], {
      type: 'returned',
      title: 'Emprunt clôturé',
      body: 'Votre emprunt a été clôturé : le matériel est marqué comme rendu.',
      link: '/historique',
    })

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
```

- [ ] **Step 2: Vérifier en local — retour de la demande active (Task 4)**

```bash
pkill -f "pickup-loan-request/index.ts"; sleep 1
deno run --node-modules-dir=none --allow-net --allow-env supabase/functions/return-loan-request/index.ts > /tmp/ret.log 2>&1 &
sleep 8
ITEM=$(curl -s "$SUPABASE_URL/rest/v1/loan_items?loan_id=eq.$LOAN&select=id" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
curl -s -w '\nreturn: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN\",\"items\":[{\"loan_item_id\":\"$ITEM\",\"quality\":\"fair\",\"returned\":true}]}"
curl -s "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN&select=status" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
curl -s "$SUPABASE_URL/rest/v1/equipment?id=eq.$UID&select=status,quality" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
```

Expected : `return: 200`, demande `closed`, unité `available` avec `quality=fair`.

- [ ] **Step 3: Nettoyer et relancer cas-auth**

```bash
curl -s -X DELETE "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -o /dev/null -w 'nettoyé: %{http_code}\n'
curl -s -X PATCH "$SUPABASE_URL/rest/v1/equipment?id=eq.$UID" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"quality":"good"}' -o /dev/null -w 'qualité restaurée: %{http_code}\n'
pkill -f "return-loan-request/index.ts"; sleep 1
set -a; source supabase/functions/.env.cas.local; set +a
CAS_INTERNAL_URL=http://localhost:3005/cas deno run --allow-net --allow-env supabase/functions/cas-auth/index.ts > /tmp/cas.log 2>&1 &
```

Supprimer aussi les notifications de test récentes (`type in (accepted, returned)` créées à l'instant).

- [ ] **Step 4: Commit**

```bash
git add supabase/functions/return-loan-request/index.ts
git commit -m "feat: return-loan-request (retour avec qualité et non-rendu)"
```

---

### Task 6: Front — types, dépendances, composant QR, QR étudiant

**Files:**
- Modify: `src/lib/types.ts`
- Create: `src/components/QrCode.tsx`
- Modify: `src/pages/student/MesDemandesPage.tsx`
- Modify: `package.json` (via npm install)

**Interfaces:**
- Consumes : colonne `pickup_token` (Task 1), statut `accepted` (Task 3).
- Produces : composant `QrCode` ; `MesDemandesPage` affiche le QR pour `accepted`/`active`.

- [ ] **Step 1: Installer les dépendances**

```bash
npm install qrcode html5-qrcode && npm install -D @types/qrcode
```

Expected : ajout dans `package.json` sans erreur.

- [ ] **Step 2: Étendre les types dans `src/lib/types.ts`**

- `EquipmentStatus` : ajouter `'reserved'` (chercher `export type EquipmentStatus`).
- `LoanStatus` (ligne 4) : `export type LoanStatus = 'pending' | 'accepted' | 'active' | 'closed' | 'rejected'`.
- `NotificationType` (ligne 54) : ajouter `'accepted'`.
- `LoanRequest` : ajouter le champ `pickup_token: string | null` après `closed_at`.

**Attention** : trois maps `Record<…>` exhaustifs deviennent incomplets et casseront `tsc`. Les compléter :

Dans `src/pages/student/DashboardPage.tsx` (map `statusLabel: Record<LoanStatus, …>`), ajouter après la ligne `pending` :

```tsx
  accepted: { label: 'Acceptée',   cls: 'border-cyan text-cyan' },
```

Dans `src/pages/admin/MaterielPage.tsx` (map `statusLabel: Record<EquipmentStatus, …>`), ajouter après la ligne `available` :

```tsx
  reserved: { label: 'Réservé', color: 'border border-cyan text-cyan' },
```

(La map de `MesDemandesPage` est complétée au Step 4.)

- [ ] **Step 3: Créer `src/components/QrCode.tsx`**

```tsx
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCode({ value, size = 160 }: { value: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(value, { width: size, margin: 1 })
      .then(u => { if (alive) setUrl(u) })
      .catch(() => { if (alive) setUrl(null) })
    return () => { alive = false }
  }, [value, size])
  if (!url) return null
  return <img src={url} width={size} height={size} alt="QR code de la demande" className="border-2 border-fg bg-white" />
}
```

- [ ] **Step 4: Afficher le QR dans `src/pages/student/MesDemandesPage.tsx`**

Ajouter l'import `import { QrCode } from '../../components/QrCode'`. Dans `statusLabel`, ajouter l'entrée `accepted: { label: 'Acceptée', color: 'border border-cyan text-cyan' }`. Dans le rendu d'une demande (dans le `<div>` de la carte, après le bloc statut), insérer :

```tsx
                  {(req.status === 'accepted' || req.status === 'active') && req.pickup_token && (
                    <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                      <QrCode value={req.pickup_token} size={112} />
                      <p className="text-[10px] font-bold uppercase tracking-[1px] text-muted">
                        {req.status === 'accepted'
                          ? 'Présentez ce code pour retirer votre matériel'
                          : 'Présentez ce code pour le retour'}
                      </p>
                    </div>
                  )}
```

- [ ] **Step 5: Vérifier tests + typage**

Run: `npm test && npx tsc -b`
Expected: vert (l'ajout de `accepted` à `LoanStatus` oblige `statusLabel` à le couvrir — géré au Step 4).

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/types.ts src/components/QrCode.tsx src/pages/student/MesDemandesPage.tsx
git commit -m "feat: types du cycle QR + composant QrCode + QR côté étudiant"
```

---

### Task 7: Modales Retrait et Retour

**Files:**
- Create: `src/components/PickupModal.tsx`
- Create: `src/components/ReturnModal.tsx`

**Interfaces:**
- Consumes : `pickup-loan-request` (Task 4), `return-loan-request` (Task 5).
- Produces : `PickupModal` et `ReturnModal`, tous deux `({ loan, onClose }: { loan: LoanRequest; onClose: () => void })`. Consommés par Tasks 8 et 9.

- [ ] **Step 1: Créer `src/components/PickupModal.tsx`**

```tsx
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQueryClient } from '@tanstack/react-query'
import type { LoanRequest } from '../lib/types'

export function PickupModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const items = loan.items ?? []
  const [present, setPresent] = useState<Record<string, boolean>>(
    Object.fromEntries(items.map(i => [i.id, true])),
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const present_item_ids = items.filter(i => present[i.id]).map(i => i.id)
    const missing_item_ids = items.filter(i => !present[i.id]).map(i => i.id)
    const res = await supabase.functions.invoke('pickup-loan-request', {
      body: { loan_id: loan.id, present_item_ids, missing_item_ids },
    })
    setLoading(false)
    if (res.error) {
      const body = await (res.error as { context?: Response }).context?.json?.().catch(() => null)
      setError(body?.error ?? res.error.message)
      return
    }
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
    qc.invalidateQueries({ queryKey: ['equipment'] })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-bg border-2 border-fg shadow-xl w-full max-w-lg p-6">
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Retrait du matériel</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
              <span className="font-bold uppercase text-xs tracking-wide text-fg">
                {item.equipment?.name ?? item.category?.name}
                {item.equipment?.serial_number && <span className="font-mono text-[10px] text-muted ml-2">#{item.equipment.serial_number}</span>}
              </span>
              <div className="flex gap-1 shrink-0 ml-2">
                <button onClick={() => setPresent(p => ({ ...p, [item.id]: true }))}
                  className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${present[item.id] ? 'border-success bg-success text-white' : 'border-border text-muted hover:border-fg'}`}>
                  Présent
                </button>
                <button onClick={() => setPresent(p => ({ ...p, [item.id]: false }))}
                  className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${!present[item.id] ? 'border-pink bg-pink text-white' : 'border-border text-muted hover:border-fg'}`}>
                  Manquant
                </button>
              </div>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Valider le retrait'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Créer `src/components/ReturnModal.tsx`**

```tsx
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQueryClient } from '@tanstack/react-query'
import type { LoanRequest, EquipmentQuality } from '../lib/types'

const QUALITIES: EquipmentQuality[] = ['excellent', 'good', 'fair', 'poor', 'damaged']

export function ReturnModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const items = loan.items ?? []
  const [state, setState] = useState<Record<string, { quality: EquipmentQuality; returned: boolean }>>(
    Object.fromEntries(items.map(i => [i.id, { quality: i.equipment?.quality ?? 'good', returned: true }])),
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const payload = items.map(i => ({ loan_item_id: i.id, quality: state[i.id].quality, returned: state[i.id].returned }))
    const res = await supabase.functions.invoke('return-loan-request', {
      body: { loan_id: loan.id, items: payload },
    })
    setLoading(false)
    if (res.error) {
      const body = await (res.error as { context?: Response }).context?.json?.().catch(() => null)
      setError(body?.error ?? res.error.message)
      return
    }
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
    qc.invalidateQueries({ queryKey: ['equipment'] })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-bg border-2 border-fg shadow-xl w-full max-w-lg p-6">
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Retour du matériel</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-3">
          {items.map(item => {
            const st = state[item.id]
            return (
              <li key={item.id} className="border-b border-border pb-3 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-xs tracking-wide text-fg">
                    {item.equipment?.name ?? item.category?.name}
                  </span>
                  <button onClick={() => setState(s => ({ ...s, [item.id]: { ...s[item.id], returned: !s[item.id].returned } }))}
                    className={`px-2 py-1 text-[9px] font-bold uppercase tracking-[1px] border-2 cursor-pointer transition-colors ${st.returned ? 'border-border text-muted hover:border-fg' : 'border-pink bg-pink text-white'}`}>
                    {st.returned ? 'Rendu' : 'Non rendu'}
                  </button>
                </div>
                {st.returned && (
                  <select value={st.quality}
                    onChange={e => setState(s => ({ ...s, [item.id]: { ...s[item.id], quality: e.target.value as EquipmentQuality } }))}
                    className="mt-2 bg-surface border-2 border-border px-2 py-1 text-xs text-fg focus:outline-none focus:border-fg">
                    {QUALITIES.map(q => <option key={q} value={q}>{q}</option>)}
                  </select>
                )}
              </li>
            )
          })}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Valider le retour'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Vérifier le typage**

Run: `npx tsc -b && npm test`
Expected: vert (`EquipmentQuality` importé depuis types ; si non exporté, l'ajouter à `src/lib/types.ts`).

- [ ] **Step 4: Commit**

```bash
git add src/components/PickupModal.tsx src/components/ReturnModal.tsx
git commit -m "feat: modales de retrait et de retour objet par objet"
```

---

### Task 8: Intégration admin — Accepter, À retirer, Retour

**Files:**
- Modify: `src/pages/admin/DemandesPage.tsx`
- Modify: `src/pages/admin/EmpruntsActifsPage.tsx`

**Interfaces:**
- Consumes : `accept-loan-request` (Task 3), `PickupModal`/`ReturnModal` (Task 7), `useAllLoanRequests` (existant).
- Produces : bouton « Accepter » ; section « À retirer » ouvrant `PickupModal` ; retour via `ReturnModal`.

- [ ] **Step 1: `DemandesPage.tsx` — renommer l'acceptation**

Dans `ApproveModal`, changer le titre `Valider la demande` → `Accepter la demande`, le libellé du bouton `Confirmer` → `Accepter`, et l'appel `supabase.functions.invoke('approve-loan-request', …)` → `invoke('accept-loan-request', …)`. Dans la liste, le bouton `<Check/> Valider` → `<Check/> Accepter`.

- [ ] **Step 2: `DemandesPage.tsx` — ajouter la section « À retirer »**

Ajouter l'import `import { PickupModal } from '../../components/PickupModal'`. Dans le composant `DemandesPage`, après `const [approving, setApproving] = useState<LoanRequest | null>(null)`, ajouter :

```tsx
  const { data: accepted } = useAllLoanRequests('accepted')
  const [pickingUp, setPickingUp] = useState<LoanRequest | null>(null)
```

Avant la fermeture du `</div>` racine (après le bloc `{approving && …}`), insérer une seconde section :

```tsx
      <h2 className="text-lg font-bold uppercase tracking-[-0.5px] text-fg mt-10 mb-4">À retirer</h2>
      {accepted?.length === 0 && <p className="text-muted text-[11px] font-bold uppercase tracking-[2px]">Aucun retrait en attente.</p>}
      <div className="space-y-3">
        {accepted?.map(req => (
          <div key={req.id} className="bg-bg border border-cyan/40 p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 hover:bg-surface transition-colors">
            <div className="min-w-0">
              <p className="font-bold uppercase text-xs tracking-wide text-fg">{req.student?.full_name}</p>
              <p className="text-muted text-xs mt-1">{req.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')}</p>
            </div>
            <button onClick={() => setPickingUp(req)}
              className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[2px] border-2 border-cyan text-cyan hover:bg-cyan hover:text-white cursor-pointer transition-colors">
              Retrait
            </button>
          </div>
        ))}
      </div>
      {pickingUp && <PickupModal loan={pickingUp} onClose={() => setPickingUp(null)} />}
```

- [ ] **Step 3: `EmpruntsActifsPage.tsx` — retour via `ReturnModal`**

Remplacer l'import `CheckCircle` et la fonction `closeLoan`. Ajouter `import { useState } from 'react'` et `import { ReturnModal } from '../../components/ReturnModal'`. Supprimer `closeLoan` (qui appelait `close-loan`). Ajouter dans le composant `const [returning, setReturning] = useState<LoanRequest | null>(null)`. Remplacer le bouton « Retour enregistré » par :

```tsx
                    <button onClick={() => setReturning(loan)}
                      className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[2px] border-2 border-success text-success hover:bg-success hover:text-white cursor-pointer transition-colors whitespace-nowrap">
                      <CheckCircle size={12} /> <span className="hidden sm:inline">Retour</span>
                    </button>
```

Garder l'import `CheckCircle`. Avant la fermeture du composant, ajouter `{returning && <ReturnModal loan={returning} onClose={() => setReturning(null)} />}`.

La `ReturnModal` préremplit la qualité depuis `item.equipment?.quality`, mais `useAllLoanRequests` ne sélectionne pas ce champ. Dans `src/hooks/useLoanRequests.ts`, dans `useAllLoanRequests`, remplacer `equipment:equipment(id,name,serial_number)` par `equipment:equipment(id,name,serial_number,quality)`.

- [ ] **Step 4: Vérifier tests + typage**

Run: `npm test && npx tsc -b`
Expected: vert.

- [ ] **Step 5: Commit**

```bash
git add src/pages/admin/DemandesPage.tsx src/pages/admin/EmpruntsActifsPage.tsx src/hooks/useLoanRequests.ts
git commit -m "feat: acceptation, section À retirer et retour via modale (admin)"
```

---

### Task 9: Page Scanner (caméra + saisie manuelle)

**Files:**
- Create: `src/components/QrScanner.tsx`
- Create: `src/pages/admin/ScannerPage.tsx`
- Modify: `src/App.tsx` (route `/admin/scanner`)
- Modify: `src/components/layout/AdminLayout.tsx` (item de nav)

**Interfaces:**
- Consumes : `PickupModal`/`ReturnModal` (Task 7) ; requête `loan_requests` par `pickup_token`.
- Produces : page `/admin/scanner`.

- [ ] **Step 1: Créer `src/components/QrScanner.tsx`**

```tsx
import { useEffect, useRef } from 'react'
import { Html5Qrcode } from 'html5-qrcode'

let counter = 0

export function QrScanner({ onScan }: { onScan: (text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const cbRef = useRef(onScan)
  cbRef.current = onScan

  useEffect(() => {
    const id = `qr-reader-${++counter}`
    if (ref.current) ref.current.id = id
    const scanner = new Html5Qrcode(id)
    let done = false
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 220 },
        decoded => {
          if (done) return
          done = true
          scanner.stop().catch(() => {}).then(() => cbRef.current(decoded))
        },
        () => {},
      )
      .catch(() => {})
    return () => { scanner.stop().catch(() => {}) }
  }, [])

  return <div ref={ref} className="w-full max-w-xs mx-auto" />
}
```

- [ ] **Step 2: Créer `src/pages/admin/ScannerPage.tsx`**

```tsx
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { QrScanner } from '../../components/QrScanner'
import { PickupModal } from '../../components/PickupModal'
import { ReturnModal } from '../../components/ReturnModal'
import type { LoanRequest } from '../../lib/types'

export function ScannerPage() {
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loan, setLoan] = useState<LoanRequest | null>(null)
  const [mode, setMode] = useState<'pickup' | 'return' | null>(null)

  async function resolve(tokenRaw: string) {
    const token = tokenRaw.trim()
    if (!token) return
    setError(null)
    const { data, error: qErr } = await supabase
      .from('loan_requests')
      .select('*, student:profiles(id,full_name,email), items:loan_items(*, category:categories(id,name), equipment:equipment(id,name,serial_number,quality))')
      .eq('pickup_token', token)
      .maybeSingle()
    if (qErr || !data) { setError('Code inconnu.'); return }
    const l = data as LoanRequest
    if (l.status === 'accepted') { setLoan(l); setMode('pickup') }
    else if (l.status === 'active') { setLoan(l); setMode('return') }
    else { setError('Cette demande n\'est ni à retirer ni à rendre.') }
  }

  function close() { setLoan(null); setMode(null); setManual('') }

  return (
    <div className="p-4 sm:p-6 max-w-xl mx-auto">
      <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg mb-6">Scanner</h1>
      <div className="bg-bg border-2 border-fg p-4">
        <QrScanner onScan={resolve} />
        <div className="mt-4 flex gap-2">
          <input value={manual} onChange={e => setManual(e.target.value)} placeholder="Ou saisir le code manuellement"
            className="flex-1 border-2 border-border bg-surface px-3 py-2 text-sm font-mono text-fg focus:outline-none focus:border-fg" />
          <button onClick={() => resolve(manual)}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer transition-colors">
            Ouvrir
          </button>
        </div>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
      </div>
      {loan && mode === 'pickup' && <PickupModal loan={loan} onClose={close} />}
      {loan && mode === 'return' && <ReturnModal loan={loan} onClose={close} />}
    </div>
  )
}
```

- [ ] **Step 3: Route dans `src/App.tsx`**

Ajouter le lazy import à côté des autres pages admin :

```tsx
const ScannerPage = lazy(() => import('./pages/admin/ScannerPage').then(m => ({ default: m.ScannerPage })))
```

Ajouter la route dans le groupe admin (à côté de `/admin/emprunts-actifs`) :

```tsx
                <Route path="/admin/scanner" element={<ScannerPage />} />
```

- [ ] **Step 4: Item de nav dans `src/components/layout/AdminLayout.tsx`**

Dans le tableau `nav`, ajouter après l'entrée `emprunts-actifs` :

```tsx
  { to: '/admin/scanner',        label: 'Scanner',      dot: '#2E9E5C' },
```

- [ ] **Step 5: Vérifier tests + typage + build**

Run: `npm test && npx tsc -b && npm run build`
Expected: vert (le build valide que `html5-qrcode`/`qrcode` s'importent correctement).

- [ ] **Step 6: Commit**

```bash
git add src/components/QrScanner.tsx src/pages/admin/ScannerPage.tsx src/App.tsx src/components/layout/AdminLayout.tsx
git commit -m "feat: page Scanner (caméra html5-qrcode + saisie manuelle)"
```

---

### Task 10: Déploiement + E2E complet + finalisation

**Files:** aucun.

**Interfaces:** Consomme tout ce qui précède.

- [ ] **Step 1: Déployer les 3 fonctions**

```bash
export SUPABASE_ACCESS_TOKEN=<token>
cd icamtrack
for fn in accept-loan-request pickup-loan-request return-loan-request; do
  supabase functions deploy $fn --project-ref ygwkmxogekfgccleohfd 2>&1 | tail -3
done
```

Expected : trois déploiements OK.

- [ ] **Step 2: E2E navigateur (front local + fonctions cloud)**

Lancer `npm run dev`. Scénario (puppeteer, contexts séparés ; le token du QR est lu depuis `loan_requests.pickup_token` en base plutôt que décodé de l'image) :

1. Eva crée une demande (catalogue → panier → soumettre) → statut `pending`.
2. `admin_test` ouvre « Demandes » → « Accepter » → confirmer. Vérifier : demande `accepted`, `pickup_token` non nul en base, unités `reserved`.
3. Charger le `pickup_token` depuis la base ; sur `/admin/scanner`, le coller dans le champ manuel → « Ouvrir » → `PickupModal` s'ouvre. Marquer tout « Présent » → « Valider le retrait ». Vérifier : demande `active`, unités `borrowed`.
4. Recoller le même token → `ReturnModal` s'ouvre. Choisir une qualité, laisser « Rendu » → « Valider le retour ». Vérifier : demande `closed`, unités `available` avec la qualité choisie.
5. Vérifier côté Eva que « Mes demandes » affiche le QR à l'étape `accepted` (capture).

Nettoyer la demande de test et restaurer les qualités/statuts touchés.

- [ ] **Step 3: Vérifier la suite complète**

Run: `npm test && npx tsc -b`
Expected: vert.

- [ ] **Step 4: Finaliser la branche**

superpowers:finishing-a-development-branch (vérifie les tests, propose merge/PR).
