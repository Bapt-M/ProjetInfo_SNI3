# Cycle de vie des demandes avec QR code

**Date :** 2026-07-21
**Statut :** validé

## Objectif

Remplacer le cycle de vie actuel des demandes (`pending → active → closed`) par un cycle en quatre étapes avec réservation du stock, QR code de retrait/retour, et validation objet par objet.

```
pending ──accept──▶ accepted ──pickup──▶ active ──return──▶ closed
(demande)          (réservé, QR)        (retiré)          (rendu)
   └────────────── reject ──────────────▶ rejected
```

## Nouveaux états

- `loan_status` : ajout de **`accepted`** (acceptée, en attente de retrait). Valeurs finales : `pending`, `accepted`, `active`, `closed`, `rejected`.
- `equipment_status` : ajout de **`reserved`** (réservé pour une demande acceptée, ni disponible ni emprunté). Valeurs finales : `available`, `reserved`, `borrowed`, `unavailable`.

Un `reserved` n'est ni `available` (donc invisible au catalogue et non ré-assignable par `pickUnits`/`resolveUnits`, qui filtrent sur `available`) ni `borrowed`.

## Étape 1 — Acceptation (`accept-loan-request`)

Rework de l'actuel `approve-loan-request`. Admin uniquement (403 sinon). Body `{ loan_id }`.

1. Charge les `loan_items` + les unités des catégories concernées.
2. `resolveUnits(itemRefs, units)` (module existant `_shared/allocate.ts`) : garde l'unité assignée si encore `available`, sinon échange contre une du même produit, sinon repli catégorie. Échec → 409 `{ error: "Stock épuisé pour … — demande impossible à honorer" }`, aucune écriture.
3. Applique : unités résolues → **`reserved`** ; `loan_items.equipment_id` mis à jour si échange.
4. Génère `pickup_token` (chaîne aléatoire opaque, ex. `crypto.randomUUID()`), écrit sur `loan_requests`.
5. Statut → `accepted`.
6. Alerte stock faible (logique existante `crossesLowStock`) : la disponibilité baisse dès la réservation, donc le contrôle reste ici.
7. Notifie l'étudiant (type `accepted`, titre « Demande acceptée », corps « Votre demande est prête : présentez votre QR code pour retirer le matériel. », lien `/mes-demandes`).

## Étape 2 — QR code (étudiant)

Dans `MesDemandesPage`, toute demande de statut `accepted` (retrait) ou `active` (retour) affiche un QR encodant le `pickup_token` (texte brut du token). Généré côté client avec `qrcode`. Légende contextuelle : « Présentez ce code pour le retrait » (accepted) ou « … pour le retour » (active). Nouveau label de statut « Acceptée ».

## Étape 3 — Retrait scanné (`pickup-loan-request`)

Nouvelle Edge Function. Admin uniquement. Body `{ loan_id, present_item_ids: string[], missing_item_ids: string[] }`.

Validation : les deux listes réunies doivent couvrir exactement les `loan_items` de la demande (sinon 400) ; la demande doit être `accepted` (sinon 409).

- Objets **présents** → équipement `borrowed`.
- Objets **manquants** → équipement `unavailable` **et suppression du `loan_item`** (le retour ne portera que sur les objets réellement retirés).
- Si au moins un présent → statut `active`.
- Si **aucun** présent (tout manquant) → statut `closed`, `admin_note` = « Aucun objet disponible au retrait », `closed_at` = maintenant.
- Notifie l'étudiant (type `returned` réutilisé pour rester dans l'énum existant, titre « Matériel retiré », corps listant les objets retirés ; si des objets manquaient, le préciser).

## Étape 4 — Retour scanné (`return-loan-request`)

Rework de `close-loan`. Admin uniquement. Body `{ loan_id, items: [{ loan_item_id, quality, returned }] }` où `quality ∈ equipment_quality` et `returned: boolean`.

Validation : la demande doit être `active` (sinon 409) ; chaque `loan_item` de la demande doit figurer une fois (sinon 400).

- Objet **rendu** (`returned: true`) → équipement `available`, `equipment.quality = quality`, `loan_item.returned_at = now`.
- Objet **non rendu** (`returned: false`) → équipement `unavailable`, `loan_item.returned_at` reste nul.
- Statut → `closed`, `closed_at = now`.
- Notifie l'étudiant (type `returned`, « Emprunt clôturé »).

## Logique pure `_shared/fulfillment.ts`

Extrait les décisions d'état, testées par Vitest (aucune API Deno) :

- `splitPickup(itemIds: string[], presentIds: string[], missingIds: string[]): { ok: true; present: string[]; missing: string[] } | { ok: false; error: string }` — vérifie la couverture exacte, renvoie les listes ou un message d'erreur.
- `nextStatusAfterPickup(presentCount: number): 'active' | 'closed'` — `active` si ≥ 1 présent, sinon `closed`.
- `validateReturn(itemIds: string[], entries: { loan_item_id: string; returned: boolean }[]): { ok: true } | { ok: false; error: string }` — vérifie que chaque item est couvert une fois.

Les Edge Functions consomment ces fonctions puis appliquent les écritures.

## Migration SQL

Fichier `supabase/migrations/20260721000000_qr_lifecycle.sql` :

```sql
alter type loan_status add value if not exists 'accepted';
alter type equipment_status add value if not exists 'reserved';
alter table loan_requests add column if not exists pickup_token text;
create unique index if not exists loan_requests_pickup_token_key
  on loan_requests (pickup_token) where pickup_token is not null;
```

`ADD VALUE` sur un énum est autorisé dans la transaction de migration (PG 15) car la nouvelle valeur n'est pas utilisée dans le même fichier. Les valeurs sont ajoutées mais consommées uniquement au runtime par les fonctions.

## Front — composants

- Dépendances npm : `qrcode` (génération, sans dépendance lourde) et `html5-qrcode` (scan caméra).
- **Page admin « Scanner »** (`ScannerPage`, route `/admin/scanner`, item de nav) : composant caméra `html5-qrcode` + champ de saisie manuelle du token en repli. À la lecture d'un token, requête `loan_requests` par `pickup_token` (RLS admin) ; selon le statut, ouvre `PickupModal` (accepted) ou `ReturnModal` (active) ; message clair si token inconnu ou demande déjà clôturée.
- **`PickupModal`** : liste des objets avec bascule Présent / Manquant par objet, bouton « Valider le retrait » → `pickup-loan-request`.
- **`ReturnModal`** : liste des objets avec sélecteur de qualité + bascule « Non rendu » par objet, bouton « Valider le retour » → `return-loan-request`.
- **Liste « À retirer »** : demandes `accepted`, affichée comme **section supplémentaire de `DemandesPage`** sous la liste des demandes en attente (titre « À retirer ») ; un bouton y ouvre `PickupModal` directement (repli sans caméra). `EmpruntsActifsPage` (active) ouvre `ReturnModal` directement (repli sans caméra pour le retour).
- **`DemandesPage`** : bouton « Valider » → « Accepter » ; l'appel vise `accept-loan-request`.
- **`MesDemandesPage`** : QR + légende pour `accepted`/`active` ; label « Acceptée ».
- **`useCart`, `create-loan-request`** : inchangés (la demande reste créée en `pending` avec unités choisies).

## Types front

- `LoanStatus` += `accepted`.
- `EquipmentStatus` += `reserved`.
- `NotificationType` += `accepted`.
- `LoanRequest` += `pickup_token: string | null`.

## Gestion d'erreur

Codes : 403 (non-admin), 400 (couverture d'items incohérente / body invalide), 409 (mauvais statut de départ, stock épuisé à l'acceptation). Aucune écriture partielle en cas d'échec de validation. Côté front, les erreurs des fonctions sont lues dans le corps de la réponse (`FunctionsHttpError.context`) et affichées dans la modale.

## Tests

- `_shared/fulfillment.ts` : `splitPickup` (couverture exacte, item en trop, item manquant), `nextStatusAfterPickup` (≥1 présent / 0 présent), `validateReturn` (ok, doublon, item absent).
- Edge Functions vérifiées en local (Deno, pattern établi) : acceptation → `reserved` + token + `accepted` ; retrait présents/manquants → `borrowed`/`unavailable` + item supprimé + `active` ; retour qualité/non-rendu → `available`/`unavailable` + `closed`.
- E2E navigateur (puppeteer) : parcours complet étudiant→admin, dont l'affichage du QR et le flux de la page Scanner via saisie manuelle du token (le scan caméra réel n'est pas automatisable en headless — vérifié via l'entrée manuelle, qui partage le même code de résolution).

## Critères de validation

1. Tests Vitest verts (dont `fulfillment.test.ts`).
2. Une demande acceptée : unités `reserved`, `pickup_token` présent, statut `accepted`, catalogue reflétant la baisse de disponibilité.
3. Retrait avec un objet manquant : l'objet devient `unavailable` et disparaît de la demande ; les autres sont `borrowed` ; statut `active`.
4. Retour avec qualités et un objet non rendu : qualités mises à jour, objet non rendu `unavailable`, autres `available`, statut `closed`.
5. Le QR affiché à l'étudiant, saisi manuellement dans la page Scanner, ouvre la bonne modale selon le statut.
6. Fonctions déployées. Après bascule du front, `approve-loan-request` et `close-loan` ne sont plus appelées ; elles restent déployées (inertes) et leur suppression est un nettoyage optionnel ultérieur.
