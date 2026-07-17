# Modification de date de retour + alerte stock faible

**Date :** 2026-07-17
**Statut :** validé

## Objectif

Deux compléments admin qui s'appuient sur le système de notification existant (`_shared/notify.ts` → cloche in-app, web push, email, avec dégradation gracieuse) :

- **A.** L'admin peut modifier la date de retour d'un emprunt actif ; l'étudiant est notifié.
- **B.** Les admins sont alertés quand une catégorie de matériel passe sous **20 % de stock disponible**.

Hors périmètre : alerte stock lors d'un passage manuel en « indisponible » depuis la page Matériel (le contrôle ne vit que dans la validation de demande), seuil configurable par catégorie, modification de date sur un emprunt non actif.

## A. Modification de la date de retour

### Edge Function `update-due-date`

- Body : `{ loan_id: string, due_date: string }` (`YYYY-MM-DD`).
- Auth : JWT requis ; l'appelant doit avoir `role = 'admin'` dans `profiles` (403 sinon).
- Validations (400) : date au format `YYYY-MM-DD` et parsable ; emprunt existant et `status = 'active'`.
- Action : update `loan_requests.due_date`, puis `notify(admin, [student_id], …)` — type `due_date`, titre « Date de retour modifiée », corps « Votre emprunt doit maintenant être rendu le {nouvelle date} (au lieu du {ancienne date}). » (si l'ancienne date était nulle : « Votre emprunt doit être rendu le {date}. »), lien `/mes-demandes`.
- Un échec de notification n'est jamais bloquant (pattern `notify()` actuel).

### UI — page admin « Emprunts actifs »

Sur chaque ligne, un bouton crayon à côté du badge de date bascule la cellule en édition : `<input type="date">` prérempli avec la date actuelle + boutons valider/annuler. Valider → `supabase.functions.invoke('update-due-date')` → invalidation de la query `loan_requests`. Erreur → `alert()` avec le message (pattern simple cohérent avec `closeLoan` qui utilise `window.confirm`).

L'étudiant voit la cloche s'allumer et, dans « Mes demandes », la nouvelle échéance (déjà stylée en rouge si dépassée).

## B. Alerte stock faible

### Logique pure `_shared/stock.ts`

- `isLowStock(available: number, total: number): boolean` — vrai si `total > 0 && available / total <= 0.2`.
- `crossesLowStock(availableBefore: number, availableAfter: number, total: number): boolean` — vrai si on **franchit** le seuil (`!isLowStock(before) && isLowStock(after)`). Notifier uniquement au franchissement évite le spam à chaque validation suivante.
- Aucune API Deno : module importable et testé par Vitest (même pattern que `cas-auth/cas.ts`).

### Intégration dans `approve-loan-request`

Après l'assignation du matériel : pour chaque catégorie touchée par la demande (dédupliquées), compter `total` (tous les équipements de la catégorie) et `available` (statut `available`) après assignation ; reconstituer `availableBefore = available + nombre d'unités de cette catégorie assignées par cette demande`. Si `crossesLowStock` → `notify(admin, adminIds(admin), …)` — type `low_stock`, titre « Stock faible : {catégorie} », corps « Il reste {available} matériel(s) disponible(s) sur {total}. », lien `/admin/materiel`.

### Affichage

`NotificationBell` affiche les notifications quel que soit leur `type` (colonne texte libre, vérifié en base) ; si la cloche mappe des icônes par type, les types `due_date` et `low_stock` reçoivent une icône, sinon rien à faire.

## Critères de validation

1. Tests Vitest verts, dont les nouveaux tests de `stock.ts` (seuil exact 20 %, franchissement, total nul).
2. Navigateur : l'admin modifie la date d'un emprunt actif → la liste se met à jour, l'étudiant reçoit la notification cloche et voit la nouvelle date dans « Mes demandes ».
3. Navigateur : une validation de demande qui fait passer une catégorie sous 20 % → notification « Stock faible » chez l'admin ; une seconde validation sous le seuil ne re-notifie pas.
4. Appel de `update-due-date` avec un compte étudiant → 403 ; date malformée → 400.
5. Déploiement : `supabase functions deploy update-due-date` et redéploiement de `approve-loan-request`.
