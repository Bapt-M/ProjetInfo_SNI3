# Choix des articles par l'étudiant — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** L'étudiant choisit les produits précis dans le catalogue, le serveur assigne les unités physiques dès la demande, l'admin ne fait que valider.

**Architecture:** Fonction pure `_shared/allocate.ts` (sélection + re-résolution d'unités) testée par Vitest ; `create-loan-request` assigne les `equipment_id` à la création ; `approve-loan-request` re-vérifie/échange sans plus recevoir d'assignations ; la modale admin devient une simple confirmation. Aucune migration (colonne `loan_items.equipment_id` existante).

**Tech Stack:** Supabase Edge Functions (Deno), supabase-js v2, React, Vitest.

**Spec :** `docs/superpowers/specs/2026-07-19-choix-articles-etudiant-design.md`
**Branche :** continuer sur `date-retour-stock-faible` (ce chantier modifie `approve-loan-request` déjà changé sur cette branche ; tout se déploiera ensemble).

## Global Constraints

- Messages d'erreur exacts : 400 « Stock insuffisant pour {nom} ({n} disponible(s), {q} demandé(s)) » ; 409 « Stock épuisé pour {nom ou catégorie} — demande impossible à honorer ».
- Aucune écriture en cas d'échec de validation (contrôle complet avant insertion/mise à jour).
- Les unités restent `available` tant que la demande est en attente.
- Fallback : un `loan_item` sans `equipment_id` (ancienne demande) est honoré par n'importe quelle unité disponible de sa catégorie.
- `_shared/allocate.ts` sans API Deno (importable par Vitest).
- Vérifications locales des fonctions : `deno run --node-modules-dir=none --allow-net --allow-env` avec les variables de `supabase/functions/.env.cas.local` (port 8000, libérer `cas-auth` pendant le test puis le relancer).
- Chemins relatifs à `icamtrack/`.

---

### Task 1: Module pur `_shared/allocate.ts`

**Files:**
- Create: `supabase/functions/_shared/allocate.ts`
- Test: `src/lib/allocate.test.ts`

**Interfaces:**
- Produces (consommé par Tasks 2 et 3) :

```typescript
export interface RequestedLine { equipment_name: string; category_id: string; quantity: number }
export interface Unit { id: string; name: string; category_id: string; status: string }
export interface LoanItemRef { id: string; category_id: string; equipment_id: string | null; category_name?: string }
export type PickResult = { ok: true; unitIds: string[] } | { ok: false; error: string }
export type ResolveResult =
  | { ok: true; resolved: Array<{ loan_item_id: string; equipment_id: string; changed: boolean }> }
  | { ok: false; error: string }
export function pickUnits(requests: RequestedLine[], units: Unit[]): PickResult
export function resolveUnits(items: LoanItemRef[], units: Unit[]): ResolveResult
```

- [ ] **Step 1: Écrire les tests (échec attendu)**

Créer `src/lib/allocate.test.ts` :

```typescript
import { pickUnits, resolveUnits } from '../../supabase/functions/_shared/allocate'
import type { Unit } from '../../supabase/functions/_shared/allocate'

const CAT = 'cat-1'
const u = (id: string, name: string, status = 'available', category_id = CAT): Unit =>
  ({ id, name, category_id, status })

const units: Unit[] = [
  u('a1', 'Arduino Uno R3'),
  u('a2', 'Arduino Uno R3'),
  u('a3', 'Arduino Uno R3', 'borrowed'),
  u('c1', 'Capteur DHT22'),
]

test('pickUnits assigne les unités disponibles du bon produit', () => {
  const r = pickUnits([{ equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 2 }], units)
  expect(r).toEqual({ ok: true, unitIds: ['a1', 'a2'] })
})

test('pickUnits refuse si stock insuffisant, avec le message exact', () => {
  const r = pickUnits([{ equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 3 }], units)
  expect(r).toEqual({ ok: false, error: 'Stock insuffisant pour Arduino Uno R3 (2 disponible(s), 3 demandé(s))' })
})

test('pickUnits gère plusieurs produits et fusionne les lignes dupliquées', () => {
  const r = pickUnits(
    [
      { equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 1 },
      { equipment_name: 'Capteur DHT22', category_id: CAT, quantity: 1 },
      { equipment_name: 'Arduino Uno R3', category_id: CAT, quantity: 1 },
    ],
    units,
  )
  expect(r.ok).toBe(true)
  if (r.ok) expect([...r.unitIds].sort()).toEqual(['a1', 'a2', 'c1'])
})

test('resolveUnits garde une unité encore disponible', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a1' }], units)
  expect(r).toEqual({ ok: true, resolved: [{ loan_item_id: 'li1', equipment_id: 'a1', changed: false }] })
})

test('resolveUnits échange contre une unité du même produit', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a3' }], units) // a3 borrowed
  expect(r).toEqual({ ok: true, resolved: [{ loan_item_id: 'li1', equipment_id: 'a1', changed: true }] })
})

test('resolveUnits honore un item sans equipment_id via la catégorie', () => {
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: null }], units)
  expect(r.ok).toBe(true)
  if (r.ok) expect(r.resolved[0].changed).toBe(true)
})

test('resolveUnits échoue avec le message exact quand plus rien n est disponible', () => {
  const onlyBorrowed: Unit[] = [u('a3', 'Arduino Uno R3', 'borrowed')]
  const r = resolveUnits([{ id: 'li1', category_id: CAT, equipment_id: 'a3' }], onlyBorrowed)
  expect(r).toEqual({ ok: false, error: 'Stock épuisé pour Arduino Uno R3 — demande impossible à honorer' })
})

test('resolveUnits ne donne pas deux fois la même unité', () => {
  const r = resolveUnits(
    [
      { id: 'li1', category_id: CAT, equipment_id: 'a1' },
      { id: 'li2', category_id: CAT, equipment_id: 'a1' },
    ],
    units,
  )
  expect(r.ok).toBe(true)
  if (r.ok) {
    const ids = r.resolved.map(x => x.equipment_id)
    expect(new Set(ids).size).toBe(2)
  }
})
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npm test -- allocate`
Expected: FAIL (module `allocate.ts` introuvable).

- [ ] **Step 3: Implémenter `supabase/functions/_shared/allocate.ts`**

```typescript
// Sélection d'unités physiques pour les demandes d'emprunt — module pur,
// aucune API Deno : importé par create/approve-loan-request et testé par Vitest.

export interface RequestedLine { equipment_name: string; category_id: string; quantity: number }
export interface Unit { id: string; name: string; category_id: string; status: string }
export interface LoanItemRef { id: string; category_id: string; equipment_id: string | null; category_name?: string }
export type PickResult = { ok: true; unitIds: string[] } | { ok: false; error: string }
export type ResolveResult =
  | { ok: true; resolved: Array<{ loan_item_id: string; equipment_id: string; changed: boolean }> }
  | { ok: false; error: string }

/** Choisit des unités disponibles pour chaque produit demandé (création de demande). */
export function pickUnits(requests: RequestedLine[], units: Unit[]): PickResult {
  // Fusionne les lignes dupliquées (même produit, même catégorie)
  const merged = new Map<string, RequestedLine>()
  for (const r of requests) {
    const key = `${r.category_id}::${r.equipment_name}`
    const m = merged.get(key)
    if (m) m.quantity += r.quantity
    else merged.set(key, { ...r })
  }

  const taken = new Set<string>()
  const unitIds: string[] = []
  for (const r of merged.values()) {
    const matching = units.filter(
      us => us.status === 'available' && us.name === r.equipment_name &&
        us.category_id === r.category_id && !taken.has(us.id),
    )
    if (matching.length < r.quantity) {
      return {
        ok: false,
        error: `Stock insuffisant pour ${r.equipment_name} (${matching.length} disponible(s), ${r.quantity} demandé(s))`,
      }
    }
    for (const us of matching.slice(0, r.quantity)) {
      taken.add(us.id)
      unitIds.push(us.id)
    }
  }
  return { ok: true, unitIds }
}

/** Re-résout les unités d'une demande au moment de la validation admin. */
export function resolveUnits(items: LoanItemRef[], units: Unit[]): ResolveResult {
  const byId = new Map(units.map(us => [us.id, us]))
  const taken = new Set<string>()
  const isFree = (us: Unit) => us.status === 'available' && !taken.has(us.id)
  const resolved: Array<{ loan_item_id: string; equipment_id: string; changed: boolean }> = []

  for (const item of items) {
    const current = item.equipment_id ? byId.get(item.equipment_id) : undefined

    if (current && isFree(current)) {
      taken.add(current.id)
      resolved.push({ loan_item_id: item.id, equipment_id: current.id, changed: false })
      continue
    }

    // Échange : même produit si on le connaît, sinon n'importe quelle unité de la catégorie
    const wantedName = current?.name
    const substitute = units.find(us =>
      isFree(us) && us.category_id === item.category_id &&
      (wantedName ? us.name === wantedName : true),
    )
    if (!substitute) {
      const label = wantedName ?? item.category_name ?? 'cette catégorie'
      return { ok: false, error: `Stock épuisé pour ${label} — demande impossible à honorer` }
    }
    taken.add(substitute.id)
    resolved.push({ loan_item_id: item.id, equipment_id: substitute.id, changed: true })
  }
  return { ok: true, resolved }
}
```

- [ ] **Step 4: Vérifier que tout passe**

Run: `npm test && npx tsc -b`
Expected: suite complète verte (8 nouveaux tests), pas d'erreur TS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/allocate.ts src/lib/allocate.test.ts
git commit -m "feat: sélection et re-résolution d'unités physiques (module pur testé)"
```

---

### Task 2: `create-loan-request` assigne les unités à la création

**Files:**
- Modify: `supabase/functions/create-loan-request/index.ts` (interface `RequestBody` lignes 10-13, bloc validation/insertion lignes 41-75)

**Interfaces:**
- Consumes: `pickUnits`, types `RequestedLine`/`Unit` de `../_shared/allocate.ts` (Task 1).
- Produces: body accepté `{ items: [{ equipment_name, category_id, quantity }], due_date? }` ; `loan_items` créés avec `equipment_id` renseigné. Task 4 (front) envoie ce nouveau format.

- [ ] **Step 1: Remplacer l'interface du body**

```typescript
interface RequestBody {
  items: Array<{ equipment_name: string; category_id: string; quantity: number }>
  due_date?: string
}
```

Ajouter l'import en tête :

```typescript
import { pickUnits } from '../_shared/allocate.ts'
```

- [ ] **Step 2: Remplacer le bloc « Verify available stock » + création des items**

Remplacer tout le bloc entre la validation `if (!items?.length)` et la notification admin par :

```typescript
    // Choisit les unités physiques demandées (échec complet si stock insuffisant)
    const categoryIds = [...new Set(items.map(i => i.category_id))]
    const { data: units } = await supabase
      .from('equipment')
      .select('id, name, category_id, status')
      .in('category_id', categoryIds)

    const picked = pickUnits(items, units ?? [])
    if (!picked.ok) {
      return new Response(
        JSON.stringify({ error: picked.error }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create loan request
    const { data: loan, error: loanErr } = await supabase
      .from('loan_requests')
      .insert({ student_id: user.id, due_date: due_date ?? null })
      .select()
      .single()

    if (loanErr) throw loanErr

    // 1 loan_item par unité physique choisie (les unités restent "available"
    // tant que la demande n'est pas validée)
    const unitById = new Map((units ?? []).map(u => [u.id, u]))
    const loanItems = picked.unitIds.map(id => ({
      loan_id: loan.id,
      category_id: unitById.get(id)!.category_id,
      equipment_id: id,
    }))

    const { error: itemsErr } = await supabase.from('loan_items').insert(loanItems)
    if (itemsErr) throw itemsErr
```

- [ ] **Step 3: Vérifier en local (Deno)**

```bash
pkill -f "cas-auth/index.ts"; sleep 1
set -a; source supabase/functions/.env.cas.local; set +a
deno run --node-modules-dir=none --allow-net --allow-env supabase/functions/create-loan-request/index.ts > /tmp/clr.log 2>&1 &
sleep 8
TOKEN_ETU=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"email":"eva.grathwohl@2028.icam.fr","password":"icam2028"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
# Produit réel avec stock : Clavier USB (catégorie c1000000-...-01)
curl -s -w '\ncréation: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ETU" -H "Content-Type: application/json" \
  -d '{"items":[{"equipment_name":"Clavier USB","category_id":"c1000000-0000-0000-0000-000000000001","quantity":2}]}'
# Stock insuffisant -> 400 avec message précis
curl -s -w '\ninsuffisant: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ETU" -H "Content-Type: application/json" \
  -d '{"items":[{"equipment_name":"Clavier USB","category_id":"c1000000-0000-0000-0000-000000000001","quantity":99}]}'
```

Expected: `création: 201` avec un id ; `insuffisant: 400` avec « Stock insuffisant pour Clavier USB (… disponible(s), 99 demandé(s)) ».

- [ ] **Step 4: Vérifier en base que les items portent les equipment_id, puis nettoyer**

```bash
LOAN_ID=<id renvoyé au step 3>
curl -s "$SUPABASE_URL/rest/v1/loan_items?loan_id=eq.$LOAN_ID&select=equipment_id,equipment(name,status)" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
# -> 2 items avec equipment_id non nuls, equipment.name = "Clavier USB", status resté "available"
curl -s -X DELETE "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN_ID" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -o /dev/null -w 'nettoyé: %{http_code}\n'
pkill -f "create-loan-request/index.ts"
```

Expected: items avec `equipment_id` remplis et unités toujours `available` ; `nettoyé: 204`. Supprimer aussi la notification admin « Nouvelle demande » créée par le test (`DELETE /rest/v1/notifications?type=eq.request&order=created_at.desc&limit=1` n'étant pas supporté, filtrer sur `created_at=gt.<il y a 5 min>`).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/create-loan-request/index.ts
git commit -m "feat: la demande d'emprunt porte les articles choisis par l'étudiant"
```

---

### Task 3: `approve-loan-request` sans assignations manuelles

**Files:**
- Modify: `supabase/functions/approve-loan-request/index.ts` (interface, boucle d'assignation, alerte stock faible)

**Interfaces:**
- Consumes: `resolveUnits`, types `LoanItemRef`/`Unit` de `../_shared/allocate.ts` (Task 1) ; `crossesLowStock` de `../_shared/stock.ts` ; `notify`/`adminIds` de `../_shared/notify.ts` (déjà importés).
- Produces: body réduit `{ loan_id: string }` → `{ success: true }` | 409 `{ error }`. Task 4 (front admin) l'appelle sans assignations.

- [ ] **Step 1: Réécrire le corps de la fonction**

Remplacer dans `approve-loan-request/index.ts` : supprimer `interface Assignment`, puis remplacer tout le bloc depuis `const { loan_id, assignments }` jusqu'à la fin de la boucle stock faible par :

```typescript
    const { loan_id }: { loan_id: string } = await req.json()

    // Items de la demande + unités des catégories concernées
    const { data: items } = await supabase
      .from('loan_items')
      .select('id, category_id, equipment_id, category:categories(name)')
      .eq('loan_id', loan_id)
    if (!items?.length) {
      return new Response(
        JSON.stringify({ error: 'Demande introuvable ou vide' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const categoryIds = [...new Set(items.map(i => i.category_id as string))]
    const { data: units } = await supabase
      .from('equipment')
      .select('id, name, category_id, status')
      .in('category_id', categoryIds)

    const itemRefs = items.map(i => ({
      id: i.id as string,
      category_id: i.category_id as string,
      equipment_id: (i.equipment_id as string | null) ?? null,
      category_name: (i.category as { name?: string } | null)?.name,
    }))
    const result = resolveUnits(itemRefs, units ?? [])
    if (!result.ok) {
      return new Response(
        JSON.stringify({ error: result.error }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    for (const r of result.resolved) {
      if (r.changed) {
        await supabase.from('loan_items').update({ equipment_id: r.equipment_id }).eq('id', r.loan_item_id)
      }
      await supabase.from('equipment').update({ status: 'borrowed' }).eq('id', r.equipment_id)
    }

    await supabase.from('loan_requests').update({ status: 'active' }).eq('id', loan_id)

    // Alerte stock faible : uniquement au franchissement du seuil de 20 %
    const resolvedByCategory = new Map<string, number>()
    for (const item of itemRefs) {
      resolvedByCategory.set(item.category_id, (resolvedByCategory.get(item.category_id) ?? 0) + 1)
    }

    for (const [categoryId, assignedCount] of resolvedByCategory) {
      const { count: total } = await supabase
        .from('equipment').select('*', { count: 'exact', head: true })
        .eq('category_id', categoryId)
      const { count: available } = await supabase
        .from('equipment').select('*', { count: 'exact', head: true })
        .eq('category_id', categoryId).eq('status', 'available')
      if (crossesLowStock((available ?? 0) + assignedCount, available ?? 0, total ?? 0)) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', categoryId).single()
        await notify(supabase, await adminIds(supabase), {
          type: 'low_stock',
          title: `Stock faible : ${cat?.name ?? 'catégorie'}`,
          body: `Il reste ${available ?? 0} matériel(s) disponible(s) sur ${total}.`,
          link: '/admin/materiel',
        })
      }
    }
```

Ajouter l'import :

```typescript
import { resolveUnits } from '../_shared/allocate.ts'
```

- [ ] **Step 2: Vérifier en local — parcours complet**

Créer une demande via la nouvelle `create-loan-request` locale (comme Task 2), puis l'approuver via `approve-loan-request` locale avec le JWT `admin_test@icam.fr` et un body `{"loan_id":"…"}` seul.

```bash
# après création d'une demande "Clavier USB x1" (LOAN_ID récupéré) :
pkill -f "create-loan-request/index.ts"; sleep 1
deno run --node-modules-dir=none --allow-net --allow-env supabase/functions/approve-loan-request/index.ts > /tmp/alr.log 2>&1 &
sleep 8
TOKEN_ADM=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"email":"admin_test@icam.fr","password":"icam2028"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
curl -s -w '\napprove: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN_ID\"}"
curl -s "$SUPABASE_URL/rest/v1/loan_items?loan_id=eq.$LOAN_ID&select=equipment(name,status)" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
```

Expected: `approve: 200`, item avec `equipment.status = "borrowed"`, demande `active`.

- [ ] **Step 3: Vérifier le 409 (stock disparu) et le fallback catégorie**

- 409 : créer une demande sur un produit, passer **toutes** les unités de ce produit en `unavailable` via REST, approuver → `409` avec « Stock épuisé pour {produit} — demande impossible à honorer », puis restaurer les statuts.
- Fallback : créer via REST une demande `pending` avec un `loan_item` sans `equipment_id` (comme les anciennes), approuver → `200`, l'item reçoit une unité de la catégorie.

- [ ] **Step 4: Tout nettoyer et relancer cas-auth**

Supprimer les demandes de test, repasser les unités en `available`, supprimer les notifications de test, puis :

```bash
pkill -f "approve-loan-request/index.ts"; sleep 1
set -a; source supabase/functions/.env.cas.local; set +a
CAS_INTERNAL_URL=http://localhost:3005/cas deno run --allow-net --allow-env supabase/functions/cas-auth/index.ts > /tmp/cas.log 2>&1 &
```

- [ ] **Step 5: Vérifier la suite de tests puis commit**

```bash
npm test
git add supabase/functions/approve-loan-request/index.ts
git commit -m "feat: validation admin sans assignation manuelle (re-résolution serveur)"
```

---

### Task 4: Front — `flatten()` par produit + modale de confirmation admin

**Files:**
- Modify: `src/hooks/useCart.ts:121-130` (`flatten`) + commentaire de tête (lignes 15-22)
- Modify: `src/pages/admin/DemandesPage.tsx` (remplacement d'`ApproveModal`)

**Interfaces:**
- Consumes: nouveau body de `create-loan-request` (Task 2) et `approve-loan-request` (Task 3).
- Produces: `flatten(): { equipment_name: string; category_id: string; quantity: number }[]`.

- [ ] **Step 1: Réécrire `flatten` dans `src/hooks/useCart.ts`**

Remplacer la fonction `flatten` et mettre à jour le commentaire du hook (« la demande reste par catégorie… » n'est plus vrai) :

```typescript
  /** Aplatit le panier en lignes produit pour la demande d'emprunt
   *  (le serveur assigne les unités physiques correspondantes). */
  const flatten = useCallback((): { equipment_name: string; category_id: string; quantity: number }[] => {
    const byProduct = new Map<string, { equipment_name: string; category_id: string; quantity: number }>()
    const add = (equipment_name: string, category_id: string, quantity: number) => {
      const key = `${category_id}::${equipment_name}`
      const line = byProduct.get(key)
      if (line) line.quantity += quantity
      else byProduct.set(key, { equipment_name, category_id, quantity })
    }
    for (const e of entries) {
      if (e.kind === 'item') add(e.equipment_name, e.category_id, e.quantity)
      else for (const l of e.lines) add(l.equipment_name, l.category_id, l.quantity)
    }
    return [...byProduct.values()]
  }, [entries])
```

Dans le commentaire d'en-tête du hook, remplacer la ligne « `flatten()` aplatit le tout en `{ category_id, quantity }` pour la demande d'emprunt (la demande reste par catégorie — l'admin assigne ensuite les unités physiques). » par « `flatten()` aplatit le tout en lignes produit `{ equipment_name, category_id, quantity }` — le serveur assigne les unités physiques dès la demande. »

- [ ] **Step 2: Remplacer `ApproveModal` dans `src/pages/admin/DemandesPage.tsx`**

Remplacer intégralement le composant `ApproveModal` (lignes 9-73) par :

```tsx
function ApproveModal({ loan, onClose }: { loan: LoanRequest; onClose: () => void }) {
  const qc = useQueryClient()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setLoading(true)
    const res = await supabase.functions.invoke('approve-loan-request', {
      body: { loan_id: loan.id },
    })
    setLoading(false)
    if (res.error) {
      // FunctionsHttpError : le message utile est dans le corps de la réponse
      const body = await (res.error as { context?: Response }).context?.json?.().catch(() => null)
      setError(body?.error ?? res.error.message)
      return
    }
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
    qc.invalidateQueries({ queryKey: ['equipment'] })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-bg border-2 border-fg shadow-xl w-full max-w-lg p-6">
        <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-1">Valider la demande</h2>
        <p className="text-sm font-bold text-fg mb-4">Étudiant : {loan.student?.full_name}</p>
        <ul className="space-y-2">
          {loan.items?.map((item: LoanItem) => (
            <li key={item.id} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
              <span className="font-bold uppercase text-xs tracking-wide text-fg">
                {item.equipment?.name ?? item.category?.name}
              </span>
              {item.equipment?.serial_number && (
                <span className="font-mono text-[10px] text-muted shrink-0 ml-2">#{item.equipment.serial_number}</span>
              )}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="text-pink text-[10px] font-bold uppercase mt-3">{error}</p>}
        <div className="flex gap-2 justify-end mt-4">
          <button onClick={onClose} className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] border-2 border-border text-muted hover:border-fg hover:text-fg cursor-pointer transition-colors">Annuler</button>
          <button onClick={submit} disabled={loading}
            className="px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer disabled:opacity-50 transition-colors">
            {loading ? 'Validation...' : 'Confirmer'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

Supprimer l'import devenu inutile `useEquipment` (ligne 4) et, dans la liste des demandes (ligne ~100), remplacer `req.items?.map(i => i.category?.name).join(', ')` par `req.items?.map(i => i.equipment?.name ?? i.category?.name).join(', ')`.

- [ ] **Step 3: Tests et typage**

Run: `npm test && npx tsc -b`
Expected: tout vert.

- [ ] **Step 4: Vérification visuelle de la modale**

Créer via REST une demande `pending` de test avec `equipment_id` renseignés (le front n'appelle pas les fonctions pour l'affichage), ouvrir « Demandes » en tant qu'`admin_test` (puppeteer, pattern existant), cliquer « Valider » : la modale liste les produits précis, **aucun sélecteur**. Ne pas cliquer « Confirmer » (la fonction cloud est encore l'ancienne). Capture d'écran, puis supprimer la demande de test.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useCart.ts src/pages/admin/DemandesPage.tsx
git commit -m "feat: panier par produit et validation admin en un clic"
```

---

### Task 5: Déploiement + E2E navigateur complet

**Files:** aucun.

**Interfaces:**
- Consumes: tout ce qui précède + les fonctions de la branche (update-due-date).

- [ ] **Step 1: Déployer (bloqué tant que la CLI n'est pas authentifiée)**

Nécessite `supabase login` (vrai terminal) ou `SUPABASE_ACCESS_TOKEN`. **S'arrêter et demander si indisponible.**

```bash
supabase functions deploy create-loan-request
supabase functions deploy approve-loan-request
supabase functions deploy update-due-date
```

- [ ] **Step 2: E2E navigateur complet**

Front local (`npm run dev`) : Eva ajoute « Kit Raspberry Pi 5 ×1 » + un capteur au panier → soumet → « Mes demandes » liste les produits précis. `admin_test` ouvre « Demandes » → la demande affiche les produits → « Valider » → confirmation en un clic → emprunt actif, unités `borrowed`. Nettoyage : retour enregistré via « Emprunts actifs ».

- [ ] **Step 3: Finaliser la branche**

Tous les tests verts → superpowers:finishing-a-development-branch (la branche porte les deux chantiers : notifications + choix des articles).
