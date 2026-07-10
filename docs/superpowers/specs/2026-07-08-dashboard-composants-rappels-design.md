# Dashboard composants, rappels de rendu & titres cliquables — Design

**Date :** 2026-07-08 · **Statut :** validé par Baptiste (section sur le dashboard admin, design complet)

## Objectif

Quatre ajouts UX sur les tableaux de bord IcamTrack :

1. **Dashboard composants (admin)** : voir les équipements les plus empruntés et l'état du parc.
2. **Rappel de rendu + date du jour** sur la page d'accueil étudiant.
3. **Idem côté admin** (date + rappel des retards/rendus proches).
4. **Titres de sections cliquables** : « Dernières demandes » / « Emprunts actifs » naviguent vers leurs pages.

## Architecture

### Nouveau module pur `src/lib/equipmentStats.ts`
- `computeTopBorrowed(items)` : agrège les `loan_items` (avec `equipment_id` non nul) par équipement, retourne le top 5 `{ id, name, count }` trié décroissant.
- `computeQualityBreakdown(equipment)` : compte par `quality` (`excellent | good | fair | poor | damaged`).
- Testé unitairement (Vitest), sans dépendance Supabase.

### Nouveau hook `useEquipmentStats` (dans `src/hooks/useDashboard.ts`)
- Une requête `loan_items` (`equipment_id, equipment:equipment(name)`) + une requête `equipment` (`quality`).
- Retourne `{ topBorrowed, quality }` via les fonctions pures ci-dessus.

### Nouveau composant `src/components/EquipmentStats.tsx`
- Grille 2 colonnes (1 sur mobile), style brutalist existant :
  - **Top emprunté** : liste classée avec rang, nom, compteur, barre de progression ambre.
  - **État du parc** : barres par qualité, libellés FR (Excellent `#2E9E5C`, Bon `#F6BE54`, Correct `#EF9A1E`, Usé `#A85A1E`, Endommagé `#E0531E`), sur le modèle de `StatusDonut`.
- Inséré sur le dashboard admin sous la rangée Répartition/Demandes.

### Nouveau composant `src/components/DueReminder.tsx`
- Props : `loans: LoanRequest[]`, `linkTo: string`, `getLabel: (loan) => string`.
- Classe chaque emprunt actif daté : en retard (`due_date < aujourd'hui`) ou à rendre sous 3 jours.
- Rend au plus deux bandeaux cliquables : rose « En retard » (avec nb de jours), jaune « À rendre bientôt ». Rien si aucun cas.
- Helper pur `classifyDueDate(dueDate, today)` dans `src/lib/equipmentStats.ts` (testé).

### Modifications de pages
- **StudentDashboard** : date du jour (format long fr-FR) sous le « Bonjour » ; `DueReminder` (labels = noms d'articles, lien `/mes-demandes`) ; titres « Emprunts actifs » et « Dernières demandes » → `Link` vers `/mes-demandes`.
- **AdminDashboard** : date du jour dans l'en-tête ; `DueReminder` sur les emprunts actifs (labels = nom d'étudiant, lien `/admin/emprunts-actifs`) ; titre « Demandes en attente » → `Link /admin/demandes` ; section `EquipmentStats`.
- **LoanTable** : prop optionnelle `linkTo` — l'en-tête « Emprunts actifs » devient un `Link` quand fournie.

## Données de démo
Le parc est actuellement 100 % `good` : diversifier les qualités en base (majorité good/excellent, quelques fair/poor/damaged) et ajouter quelques emprunts clôturés historiques pour rendre le top 5 significatif.

## Tests
- `src/lib/equipmentStats.test.ts` : agrégation top emprunté (tri, égalités, items sans équipement), répartition qualité, `classifyDueDate` (retard, sous 3 jours, ok, sans date).
- Vérification manuelle : les deux dashboards dans le navigateur, navigation des titres.
