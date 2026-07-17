# Date de retour modifiable + alerte stock faible — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** L'admin modifie la date de retour d'un emprunt actif (l'étudiant est notifié) et les admins sont alertés quand une catégorie passe sous 20 % de stock disponible.

**Architecture:** Nouvelle Edge Function `update-due-date` (admin-only) + contrôle de franchissement de seuil intégré à `approve-loan-request`, les deux via le helper `notify()` existant (cloche + push + email). Logique de seuil dans un module pur `_shared/stock.ts` testé par Vitest. UI : édition en ligne de la date dans « Emprunts actifs ».

**Tech Stack:** Supabase Edge Functions (Deno), supabase-js v2, React, Vitest.

**Spec :** `docs/superpowers/specs/2026-07-17-date-retour-stock-faible-design.md`

## Global Constraints

- Seuil stock faible : `available / total <= 0.2` avec `total > 0` ; notification **uniquement au franchissement** (avant > 20 %, après ≤ 20 %).
- Nouveaux types de notification : `due_date` et `low_stock` (colonne `notifications.type` = texte libre, pas de migration).
- Textes exacts : titre « Date de retour modifiée » / corps « Votre emprunt doit maintenant être rendu le {new} (au lieu du {old}). » (ou « Votre emprunt doit être rendu le {new}. » si pas d'ancienne date), lien `/mes-demandes` ; titre « Stock faible : {catégorie} » / corps « Il reste {available} matériel(s) disponible(s) sur {total}. », lien `/admin/materiel`.
- `update-due-date` : 401 sans JWT, 403 si non-admin, 400 si date invalide (`YYYY-MM-DD`) ou emprunt non actif.
- `_shared/stock.ts` sans API Deno (importable par Vitest).
- Échec de notification jamais bloquant.
- Chemins relatifs à `icamtrack/` sauf mention contraire.
- Les vérifications locales des fonctions utilisent `deno run` avec les variables de `supabase/functions/.env.cas.local` (pattern validé sur cas-auth), pas `supabase functions serve`.

---

### Task 1: Module pur `_shared/stock.ts`

**Files:**
- Create: `supabase/functions/_shared/stock.ts`
- Test: `src/lib/stock.test.ts`

**Interfaces:**
- Produces: `isLowStock(available: number, total: number): boolean` et `crossesLowStock(availableBefore: number, availableAfter: number, total: number): boolean`. Task 3 importe `crossesLowStock` depuis `../_shared/stock.ts`.

- [ ] **Step 1: Écrire les tests (échec attendu)**

Créer `src/lib/stock.test.ts` :

```typescript
import { isLowStock, crossesLowStock } from '../../supabase/functions/_shared/stock'

test('stock faible à exactement 20 %', () => {
  expect(isLowStock(1, 5)).toBe(true)
})

test('pas de stock faible au-dessus de 20 %', () => {
  expect(isLowStock(2, 5)).toBe(false)
  expect(isLowStock(5, 5)).toBe(false)
})

test('total nul : jamais de stock faible', () => {
  expect(isLowStock(0, 0)).toBe(false)
})

test('franchissement du seuil détecté', () => {
  expect(crossesLowStock(2, 1, 5)).toBe(true) // 40 % -> 20 %
})

test('pas de re-alerte si déjà sous le seuil', () => {
  expect(crossesLowStock(1, 0, 5)).toBe(false) // 20 % -> 0 %
})

test('pas d alerte sans changement sous le seuil', () => {
  expect(crossesLowStock(3, 3, 5)).toBe(false)
})
```

- [ ] **Step 2: Vérifier l'échec**

Run: `npm test -- stock`
Expected: FAIL (module `stock.ts` introuvable).

- [ ] **Step 3: Implémenter `supabase/functions/_shared/stock.ts`**

```typescript
// Seuil de stock faible (20 %) — module pur, aucune API Deno :
// importé par approve-loan-request et par les tests Vitest du front.

export function isLowStock(available: number, total: number): boolean {
  return total > 0 && available / total <= 0.2
}

export function crossesLowStock(availableBefore: number, availableAfter: number, total: number): boolean {
  return !isLowStock(availableBefore, total) && isLowStock(availableAfter, total)
}
```

- [ ] **Step 4: Vérifier que tout passe**

Run: `npm test && npx tsc -b`
Expected: suite complète verte, pas d'erreur TS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/stock.ts src/lib/stock.test.ts
git commit -m "feat: seuil de stock faible 20 % (module pur testé)"
```

---

### Task 2: Edge Function `update-due-date`

**Files:**
- Create: `supabase/functions/update-due-date/index.ts`
- Modify: `supabase/functions/_shared/notify.ts:7` (union `type` de `NotifyPayload`)

**Interfaces:**
- Consumes: `notify(admin, userIds, payload)` de `../_shared/notify.ts`.
- Produces: endpoint POST `{ loan_id: string, due_date: 'YYYY-MM-DD' }` → `{ success: true }` | erreurs 400/401/403. Task 4 l'appelle via `supabase.functions.invoke('update-due-date', { body })`.

- [ ] **Step 1: Étendre `NotifyPayload` dans `supabase/functions/_shared/notify.ts`**

Remplacer la ligne `type: 'request' | 'overdue' | 'returned'` par :

```typescript
  type: 'request' | 'overdue' | 'returned' | 'due_date' | 'low_stock'
```

- [ ] **Step 2: Créer `supabase/functions/update-due-date/index.ts`**

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id, due_date }: { loan_id?: string; due_date?: string } = await req.json()
    if (!loan_id || !due_date || !/^\d{4}-\d{2}-\d{2}$/.test(due_date) || Number.isNaN(Date.parse(due_date))) {
      return json({ error: 'loan_id et due_date (YYYY-MM-DD) requis' }, 400)
    }

    const { data: loan } = await supabase
      .from('loan_requests')
      .select('id, student_id, status, due_date')
      .eq('id', loan_id)
      .single()
    if (!loan || loan.status !== 'active') return json({ error: 'Emprunt actif introuvable' }, 400)

    const { error: updErr } = await supabase.from('loan_requests').update({ due_date }).eq('id', loan_id)
    if (updErr) return json({ error: updErr.message }, 500)

    const fmt = (d: string) => new Date(d).toLocaleDateString('fr-FR')
    await notify(supabase, [loan.student_id as string], {
      type: 'due_date',
      title: 'Date de retour modifiée',
      body: loan.due_date
        ? `Votre emprunt doit maintenant être rendu le ${fmt(due_date)} (au lieu du ${fmt(loan.due_date as string)}).`
        : `Votre emprunt doit être rendu le ${fmt(due_date)}.`,
      link: '/mes-demandes',
    })

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
```

- [ ] **Step 3: Lancer la fonction en local (Deno)**

```bash
set -a; source supabase/functions/.env.cas.local; set +a
deno run --allow-net --allow-env supabase/functions/update-due-date/index.ts &
sleep 4
```

Expected: la fonction écoute sur `http://localhost:8000`.

- [ ] **Step 4: Vérifier 403 (étudiant), 400 (date invalide) et succès (admin)**

```bash
set -a; source supabase/functions/.env.cas.local; set +a
TOKEN_ETU=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"email":"eva.grathwohl@2028.icam.fr","password":"icam2028"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
TOKEN_ADM=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"email":"admin_test@icam.fr","password":"icam2028"}' | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
LOAN=$(curl -s "$SUPABASE_URL/rest/v1/loan_requests?status=eq.active&select=id,due_date&limit=1" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY")
LOAN_ID=$(echo $LOAN | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")
OLD_DATE=$(echo $LOAN | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['due_date'])")

# étudiant -> 403
curl -s -o /dev/null -w 'etudiant: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ETU" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN_ID\",\"due_date\":\"2026-08-01\"}"
# date invalide -> 400
curl -s -o /dev/null -w 'date invalide: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN_ID\",\"due_date\":\"01/08/2026\"}"
# admin -> 200 + notification créée
curl -s -w '\nadmin: %{http_code}\n' -X POST http://localhost:8000 -H "Authorization: Bearer $TOKEN_ADM" -H "Content-Type: application/json" -d "{\"loan_id\":\"$LOAN_ID\",\"due_date\":\"2026-08-01\"}"
curl -s "$SUPABASE_URL/rest/v1/notifications?type=eq.due_date&select=title,body&order=created_at.desc&limit=1" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
```

Expected: `403`, `400`, `{"success":true}` + `200`, et la notification « Date de retour modifiée » avec l'ancienne et la nouvelle date.

- [ ] **Step 5: Restaurer la date d'origine et arrêter la fonction**

```bash
curl -s -X PATCH "$SUPABASE_URL/rest/v1/loan_requests?id=eq.$LOAN_ID" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d "{\"due_date\":\"$OLD_DATE\"}" -o /dev/null -w 'restauré: %{http_code}\n'
pkill -f "update-due-date/index.ts"
```

Expected: `restauré: 204`.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/update-due-date/index.ts supabase/functions/_shared/notify.ts
git commit -m "feat: Edge Function update-due-date (admin) avec notification étudiant"
```

---

### Task 3: Alerte stock faible dans `approve-loan-request`

**Files:**
- Modify: `supabase/functions/approve-loan-request/index.ts` (imports + bloc après la mise à jour du statut, lignes 30-35 actuelles)

**Interfaces:**
- Consumes: `crossesLowStock` de `../_shared/stock.ts` (Task 1), `notify` et `adminIds` de `../_shared/notify.ts`.
- Produces: comportement — toute validation qui fait franchir les 20 % à une catégorie insère une notification `low_stock` pour chaque admin.

- [ ] **Step 1: Ajouter les imports en tête de `approve-loan-request/index.ts`**

```typescript
import { notify, adminIds } from '../_shared/notify.ts'
import { crossesLowStock } from '../_shared/stock.ts'
```

- [ ] **Step 2: Ajouter le contrôle de stock après `update({ status: 'active' })`**

Juste après la ligne `await supabase.from('loan_requests').update({ status: 'active' }).eq('id', loan_id)` :

```typescript
    // Alerte stock faible : uniquement au franchissement du seuil de 20 %
    const { data: assignedItems } = await supabase
      .from('loan_items')
      .select('category_id')
      .in('id', assignments.map(a => a.loan_item_id))
    const assignedByCategory = new Map<string, number>()
    for (const it of assignedItems ?? []) {
      const cid = it.category_id as string
      assignedByCategory.set(cid, (assignedByCategory.get(cid) ?? 0) + 1)
    }

    for (const [categoryId, assignedCount] of assignedByCategory) {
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

- [ ] **Step 3: Vérifier en local avec une vraie validation**

Créer une demande de test sur la plus petite catégorie, la valider via la fonction locale, vérifier la notification, puis tout nettoyer. Script (depuis `icamtrack/`) :

```bash
set -a; source supabase/functions/.env.cas.local; set +a
deno run --allow-net --allow-env supabase/functions/approve-loan-request/index.ts &
sleep 4
node /dev/stdin <<'EOF'
const URL = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }
const api = async (p, o = {}) => {
  const r = await fetch(`${URL}${p}`, { ...o, headers: { ...H, ...(o.headers ?? {}) } })
  if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`)
  const t = await r.text(); return t ? JSON.parse(t) : null
}
// 1. Trouver la catégorie avec le moins de disponibles (>0)
const eq = await api('/rest/v1/equipment?select=id,category_id,status')
const byCat = {}
for (const e of eq) {
  byCat[e.category_id] ??= { total: 0, avail: [], borrowed: 0 }
  byCat[e.category_id].total++
  if (e.status === 'available') byCat[e.category_id].avail.push(e.id)
}
const [cid, info] = Object.entries(byCat).filter(([, i]) => i.avail.length > 0).sort((a, b) => a[1].avail.length - b[1].avail.length)[0]
// Nombre à emprunter pour passer sous 20 % : avail - floor(0.2*total)
const toBorrow = Math.max(1, info.avail.length - Math.floor(0.2 * info.total))
console.log(`catégorie ${cid}: ${info.avail.length}/${info.total} dispo, on en assigne ${toBorrow}`)
// 2. Demande de test au nom d'eva
const [{ id: student }] = await api('/rest/v1/profiles?email=eq.eva.grathwohl@2028.icam.fr&select=id')
const [reqRow] = await api('/rest/v1/loan_requests', { method: 'POST', body: JSON.stringify({ student_id: student, status: 'pending', due_date: '2026-08-01' }) })
const items = []
for (let i = 0; i < toBorrow; i++) {
  const [it] = await api('/rest/v1/loan_items', { method: 'POST', body: JSON.stringify({ loan_id: reqRow.id, category_id: cid }) })
  items.push(it.id)
}
// 3. Approuver via la fonction locale avec le JWT admin
const tok = await (await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin_test@icam.fr', password: 'icam2028' }) })).json()
const res = await fetch('http://localhost:8000', {
  method: 'POST', headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ loan_id: reqRow.id, assignments: items.map((li, i) => ({ loan_item_id: li, equipment_id: info.avail[i] })) }),
})
console.log('approve:', res.status, await res.text())
// 4. Notification low_stock ?
const notifs = await api('/rest/v1/notifications?type=eq.low_stock&select=title,body&order=created_at.desc&limit=1')
console.log('notification:', JSON.stringify(notifs))
// 5. Nettoyage : équipements dispo, demande supprimée, notifications de test supprimées
for (let i = 0; i < toBorrow; i++) await api(`/rest/v1/equipment?id=eq.${info.avail[i]}`, { method: 'PATCH', body: JSON.stringify({ status: 'available' }) })
await api(`/rest/v1/loan_requests?id=eq.${reqRow.id}`, { method: 'DELETE' })
await api('/rest/v1/notifications?type=eq.low_stock', { method: 'DELETE' })
console.log('nettoyé')
EOF
pkill -f "approve-loan-request/index.ts"
```

Expected: `approve: 200 {"success":true}` et une notification « Stock faible : … » avec le compte exact, puis `nettoyé`.

- [ ] **Step 4: Vérifier la suite de tests**

Run: `npm test`
Expected: tout vert (le module stock est déjà couvert par Task 1).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/approve-loan-request/index.ts
git commit -m "feat: alerte admins en cas de stock faible à la validation"
```

---

### Task 4: Front — édition de date + types de notification

**Files:**
- Modify: `src/lib/types.ts` (union `NotificationType`)
- Modify: `src/components/NotificationBell.tsx:8-12` (map `typeColor`)
- Modify: `src/pages/admin/EmpruntsActifsPage.tsx`

**Interfaces:**
- Consumes: endpoint `update-due-date` (Task 2) via `supabase.functions.invoke`.
- Produces: UI d'édition ; types `due_date` / `low_stock` rendus par la cloche.

- [ ] **Step 1: Étendre `NotificationType` dans `src/lib/types.ts`**

Trouver la définition (`grep -n "NotificationType" src/lib/types.ts`) et la remplacer par :

```typescript
export type NotificationType = 'request' | 'overdue' | 'returned' | 'due_date' | 'low_stock'
```

- [ ] **Step 2: Compléter `typeColor` dans `src/components/NotificationBell.tsx`**

```typescript
const typeColor: Record<AppNotification['type'], string> = {
  request: 'bg-cyan',
  overdue: 'bg-pink',
  returned: 'bg-success',
  due_date: 'bg-yellow',
  low_stock: 'bg-pink',
}
```

- [ ] **Step 3: Ajouter l'édition de date dans `src/pages/admin/EmpruntsActifsPage.tsx`**

Remplacer l'import lucide et ajouter l'état + le handler :

```tsx
import { useState } from 'react'
import { CheckCircle, Pencil, X, Check } from 'lucide-react'
```

Dans le composant, après `const qc = useQueryClient()` :

```tsx
  const [editingId, setEditingId] = useState<string | null>(null)
  const [newDate, setNewDate] = useState('')
  const [saving, setSaving] = useState(false)

  async function saveDueDate(loanId: string) {
    if (!newDate) return
    setSaving(true)
    const { error } = await supabase.functions.invoke('update-due-date', {
      body: { loan_id: loanId, due_date: newDate },
    })
    setSaving(false)
    if (error) {
      window.alert('Échec de la modification de la date de retour.')
      return
    }
    setEditingId(null)
    qc.invalidateQueries({ queryKey: ['loan_requests'] })
  }
```

Remplacer la cellule « Retour prévu » (le `<td>` qui affiche le badge de date) par :

```tsx
                  <td className="px-4 py-3">
                    {editingId === loan.id ? (
                      <span className="flex items-center gap-1">
                        <input
                          type="date"
                          value={newDate}
                          onChange={e => setNewDate(e.target.value)}
                          className="border-2 border-border bg-surface px-2 py-1 text-xs font-mono text-fg focus:outline-none focus:border-fg"
                        />
                        <button onClick={() => saveDueDate(loan.id)} disabled={saving}
                          aria-label="Valider la date"
                          className="p-1 border-2 border-success text-success hover:bg-success hover:text-white cursor-pointer transition-colors disabled:opacity-50">
                          <Check size={12} />
                        </button>
                        <button onClick={() => setEditingId(null)}
                          aria-label="Annuler"
                          className="p-1 border-2 border-border text-muted hover:text-fg cursor-pointer transition-colors">
                          <X size={12} />
                        </button>
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        {loan.due_date
                          ? <span className={`inline-block whitespace-nowrap text-[10px] font-bold uppercase border px-2 py-0.5 ${isLate ? 'border-pink text-pink' : 'border-border text-muted'}`}>
                              {new Date(loan.due_date).toLocaleDateString('fr-FR')}
                              {isLate && ' ⚠'}
                            </span>
                          : <span className="text-muted text-xs font-mono">—</span>
                        }
                        <button
                          onClick={() => { setEditingId(loan.id); setNewDate(loan.due_date ?? '') }}
                          aria-label="Modifier la date de retour"
                          className="p-1 text-muted hover:text-fg cursor-pointer transition-colors">
                          <Pencil size={12} />
                        </button>
                      </span>
                    )}
                  </td>
```

- [ ] **Step 4: Tests et typage**

Run: `npm test && npx tsc -b`
Expected: tout vert (si `typeColor` ou `NotificationType` étaient incomplets, `tsc` échouerait).

- [ ] **Step 5: Commit**

```bash
git add src/lib/types.ts src/components/NotificationBell.tsx src/pages/admin/EmpruntsActifsPage.tsx
git commit -m "feat: édition de la date de retour et nouveaux types de notification"
```

---

### Task 5: Déploiement + vérification navigateur

**Files:** aucun (déploiement + E2E).

**Interfaces:**
- Consumes: tout ce qui précède.

- [ ] **Step 1: Déployer les deux fonctions**

Nécessite la CLI authentifiée (`supabase login` dans un vrai terminal, ou `SUPABASE_ACCESS_TOKEN`). Si aucun des deux n'est disponible, **s'arrêter et demander** plutôt que de contourner.

```bash
supabase functions deploy update-due-date
supabase functions deploy approve-loan-request
```

Expected: deux déploiements OK.

- [ ] **Step 2: Vérification navigateur (feature A)**

Avec le front lancé (`npm run dev`) : connexion `admin_test@icam.fr` / `icam2028` → « Emprunts actifs » → crayon sur un emprunt → nouvelle date → valider. La liste se met à jour. Puis connexion `eva.grathwohl@2028.icam.fr` (si c'est son emprunt) : cloche = notification « Date de retour modifiée », « Mes demandes » affiche la nouvelle échéance. Remettre ensuite la date d'origine via la même UI.

- [ ] **Step 3: Vérification feature B**

Déjà validée en local (Task 3, Step 3) contre la vraie base ; après déploiement, refaire une validation via l'UI n'est nécessaire que si une vraie demande en attente s'y prête — sinon considérer la vérification locale comme suffisante.

- [ ] **Step 4: Commit final de la doc si nécessaire**

Rien à documenter côté README (fonctionnalités internes à l'app). Vérifier `git status` propre sur les fichiers du plan.
