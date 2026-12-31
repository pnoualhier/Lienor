# Guide de création d’un module Lienor

Ce guide explique comment concevoir et intégrer un nouveau module (par exemple l’un des modules en conception : `genealogy`, `recipes`, `journal`, `location`, `documents`, `directory`) sans modifier la messagerie ni l’authentification existantes.

## 1. Déclarer le module dans les registres

1. **Backend** (`backend/app/modules/registry.py`) :
   - Définir une entrée `ModuleDefinition` dans `MODULE_REGISTRY`.
   - Renseigner `id`, `name`, `description`, `version`, `category`, `status` (`"active"` une fois prêt), `default_enabled`, `dependencies`, `permissions`, `route_prefix`, `frontend_route`, `migrations`, `doc_path` et `e2ee_note`.
2. **Permissions** (`backend/app/core/permissions.py`) :
   - Ajouter les actions du module dans `MODULE_PERMISSIONS_CATALOG`.
   - Attribuer les droits par défaut aux rôles (`owner`, `admin`, `member`, `guest`) dans `DEFAULT_ROLE_PERMISSIONS`.
3. **Frontend** (`src/modules/registry.ts`) :
   - Maintenir le miroir de métadonnées `DEFAULT_MODULE_CATALOG` aligné avec le backend (sans aucune donnée métier fictive).

## 2. Base de données et migration Alembic

1. Déclarer les tables SQLAlchemy dans `backend/app/models/` (clé étrangère `ON DELETE CASCADE` ou `SET NULL` cohérente vers `family_members.id`).
2. Créer une migration versionnée dans `backend/alembic/versions/` avec `upgrade()` et `downgrade()` complets.
3. Tester la migration sur une base PostgreSQL Debian vierge puis en mise à niveau depuis la révision précédente.

## 3. API backend protégée par garde de module

1. Créer un routeur FastAPI dans `backend/app/api/v1/endpoints/<module>.py`.
2. Protéger **chaque** route avec :
   - `Depends(require_module_enabled("<module_id>"))` (renvoie `403` si désactivé, `404` si encore `planned`).
   - `Depends(require_permission("<module>:<action>"))`.
3. Enregistrer le routeur dans `backend/app/api/v1/router.py`.
4. Si le module gère des fichiers privés :
   - Les chiffrer **côté client** (`AES-256-GCM`) avant l’envoi.
   - Stocker uniquement des blobs binaires opaques avec noms UUID validés et confinement strict de chemin.

## 4. Interface React

1. Créer la page dans `src/pages/<Module>Page.tsx` avec états vides propres (aucune fausse donnée de démonstration).
2. Enregistrer la route en chargement paresseux (`lazy`) dans `src/App.tsx`, entourée de :
   ```tsx
   <RequireAuth>
     <ModuleGuard moduleId="<module_id>">
       <MonModulePage />
     </ModuleGuard>
   </RequireAuth>
   ```
3. Ajouter le lien dans `src/components/AppShell.tsx` et dans la grille d’accueil `src/pages/HomePage.tsx`, conditionnés à `isModuleEnabled('<module_id>') && hasPermission('<module>:read')`.

## 5. Confidentialité, tests et validation

1. Mettre à jour `docs/modules/PRIVACY_BY_MODULE.md` (données collectées, stockage, chiffrement réel, droits d’accès, export et suppression).
2. Ajouter des tests unitaires dans `backend/tests/` et vérifier `pytest`, `compileall`, `npm run lint` et `npm run build`.
3. Valider le comportement réel sur serveur Debian (activation/désactivation, dépendances, rôles, sauvegarde et suppression) avant de passer `status` à `"active"`.

## Exigences particulières pour les modules futurs sensibles

- **`location` (Localisation facultative)** : désactivé par défaut, opt-in explicite temporaire, chiffrement E2EE strict et purge automatique à expiration.
- **`documents` (Documents familiaux)** : chiffrement client `AES-256-GCM` obligatoire avant tout envoi serveur, comme pour les albums privés.
