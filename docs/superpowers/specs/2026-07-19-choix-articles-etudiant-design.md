# Choix des articles par l'étudiant, validation simple par l'admin

**Date :** 2026-07-19
**Statut :** validé

## Problème

Aujourd'hui le panier étudiant connaît le produit précis (« Kit Raspberry Pi 5 ») mais `useCart.flatten()` réduit la demande à des couples `{ category_id, quantity }` : le choix de l'étudiant est perdu, et c'est l'admin qui doit assigner les unités physiques dans une modale à la validation. Comportement voulu : **l'étudiant choisit, l'admin valide**.

## Décisions

- L'étudiant choisit le **produit** (nom, ex. « Kit Raspberry Pi 5 » ×2), pas l'unité physique : le serveur choisit les numéros de série automatiquement parmi les unités `available`.
- Assignation **dès la création de la demande** (`loan_items.equipment_id` renseigné immédiatement — colonne existante, aucune migration).
- Les unités restent `available` tant que la demande est en attente (pas de blocage de stock par une demande non validée) ; la validation re-vérifie et échange les unités si nécessaire.

## Modifications

### `useCart.flatten()` (front)

Renvoie `[{ equipment_name, category_id, quantity }]` — une ligne par produit, plus de fusion par catégorie. (Les lignes de kit portent déjà `equipment_name` et `category_id`.)

### `create-loan-request` (Edge Function)

- Body : `{ items: [{ equipment_name, category_id, quantity }], due_date? }`.
- Pour chaque ligne : liste les unités `available` de ce nom dans cette catégorie. S'il en manque → **400** `{ error: "Stock insuffisant pour {nom} ({n} disponible(s), {q} demandé(s))" }` et **aucune** écriture (validation complète avant insertion).
- Sinon : crée un `loan_item` par unité avec `equipment_id` + `category_id`. Les statuts équipements ne changent pas.
- La sélection d'unités est une fonction pure `pickUnits` dans `_shared/allocate.ts` (voir Tests).

### `approve-loan-request` (Edge Function)

- Body réduit à `{ loan_id }` (plus d'`assignments`).
- Pour chaque `loan_item` de la demande :
  - si son `equipment_id` pointe une unité encore `available` → on la garde ;
  - sinon, unité de **même nom** encore disponible → échange silencieux (`loan_item.equipment_id` mis à jour) ;
  - item sans `equipment_id` (demande d'avant ce changement) → n'importe quelle unité disponible de sa **catégorie** (comportement de secours) ;
  - plus rien de disponible → **409** `{ error: "Stock épuisé pour {nom ou catégorie} — demande impossible à honorer" }` et aucune écriture (l'admin peut refuser avec note).
- Si tout est résolu : unités en `borrowed`, demande `active`, puis alerte stock faible existante (recalculée depuis les items résolus, la variable `assignments` disparaît).

### `DemandesPage` (admin)

- La liste des demandes affiche les noms précis (`item.equipment?.name ?? item.category?.name` — déjà le cas dans le rendu des items).
- `ApproveModal` (sélecteurs d'assignation) est remplacée par une confirmation simple : liste des articles demandés (nom + n° de série si présent), boutons Confirmer/Annuler. Erreur 409 affichée dans la modale.

### Affichage étudiant

Rien à changer : « Mes demandes » et les dashboards affichent déjà `equipment?.name ?? category?.name`, ils montreront donc les produits choisis dès la création.

## Hors périmètre

Réservation dure du stock à la demande (statut `reserved`), choix de l'unité physique par l'étudiant, modification des demandes en attente.

## Tests

- `_shared/allocate.ts` : fonction pure `pickUnits(requests, units)` — entrée : lignes demandées `{ equipment_name, category_id, quantity }` + unités `{ id, name, category_id, status }` ; sortie : `{ ok: true, unitIds }` ou `{ ok: false, error }` (message exact du 400). Testée par Vitest : stock suffisant, insuffisant (message), plusieurs produits, produit réparti sur plusieurs lignes de panier.
- La logique de re-résolution de `approve-loan-request` (garder / échanger / secours catégorie / échec) : fonction pure `resolveUnits(items, units)` dans le même module, testée par Vitest.
- E2E navigateur local : l'étudiant met « Kit Raspberry Pi 5 ×1 » + un capteur au panier → la demande liste ces produits côté admin → validation en un clic → unités `borrowed`, emprunt actif avec les bons noms.
- Cas d'erreur : demander plus que le stock → message 400 côté étudiant ; validation quand le stock a disparu entre-temps → 409 côté admin.

## Critères de validation

1. Tests Vitest verts (dont `allocate.test.ts`).
2. Une demande créée depuis le catalogue porte les `equipment_id` dès sa création (visible en base).
3. La modale admin ne contient plus aucun sélecteur d'équipement.
4. Les demandes en attente antérieures au changement restent validables (fallback catégorie).
5. Les fonctions `create-loan-request` et `approve-loan-request` vérifiées en local (Deno) avant déploiement.
