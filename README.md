# OlogicWeb

CMS par blocs : un site public rendu par Node.js et une administration protégée, avec éditeur visuel, thèmes, données et export JSON. Tout le contenu est dans MongoDB, images comprises.

## Installation

Il faut Node.js 24.7 ou plus récent et un serveur MongoDB 4.4 ou plus récent.

```bash
npm install
cp .env.example .env      # puis indiquer MONGODB_URI
npm run build
npm start
```

Au premier démarrage, la console affiche une adresse `/admin/setup` et un jeton. Ils servent à créer le premier administrateur et le contenu de départ. Le jeton change à chaque démarrage tant que l'installation n'est pas faite.

Le compte MongoDB doit pouvoir lire, écrire et créer des index dans la base choisie. Réservez une base au CMS : le navigateur de données montre toutes les collections de cette base aux administrateurs.

### Mise en production

- `deploy/ologicweb.service` est un exemple de service systemd.
- Le serveur parle HTTP. Placez un reverse proxy HTTPS devant, puis réglez `TRUST_PROXY=true` et `PUBLIC_URL` dans `.env`. Le proxy doit transmettre `Host` et `X-Forwarded-Proto`. Sans `TRUST_PROXY`, le cookie de session n'est pas marqué `Secure` et la limite de tentatives compte tous les visiteurs ensemble.
- N'activez pas `TRUST_PROXY` si le serveur est joignable directement : un visiteur pourrait falsifier son adresse IP.

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | Serveur sur le port 3000 et administration sur http://localhost:5173/admin/, rechargés à chaque changement |
| `npm run build` | Compile l'administration et le serveur |
| `npm start` | Démarre la version compilée |
| `npm test` | Tests unitaires et d'API |
| `npm run test:e2e` | Compile, puis teste dans Chromium (`npx playwright install chromium` la première fois) |
| `npm run typecheck`, `npm run lint` | Vérifications du code |

Les tests utilisent une base MongoDB temporaire, jamais celle de `.env`.

## Organisation

```
packages/shared   schémas Zod, grille, génération du CSS, format d'export
packages/blocks   les blocs : un dossier chacun, inscrits dans src/registry.ts
apps/server       API, rendu du site, authentification, import et export
apps/admin        administration et éditeur (React)
templates/        grilles, modèles de page et thèmes fournis (JSON)
```

Le même composant React affiche un bloc dans l'éditeur et sur le site. Les visiteurs reçoivent du HTML et du CSS, sans React.

### Ajouter un bloc

1. Créez `packages/blocks/src/mon-bloc/index.tsx` avec `defineBlock` (prenez `separator` comme exemple simple).
2. Décrivez ses propriétés (`schema`), ses valeurs de départ (`defaults`), ses champs d'édition (`fields`) et son affichage (`render`).
3. Inscrivez-le dans `packages/blocks/src/registry.ts`.

La palette, l'inspecteur, la validation et le rendu suivent sans autre changement. Une propriété qui contient du HTML doit figurer dans `htmlProps` pour être nettoyée par le serveur.

### Ajouter un modèle de page ou un thème fourni

Exportez-le depuis l'administration, déposez le fichier dans `templates/pages` ou `templates/themes`, puis ajoutez-le aux listes de `apps/server/src/templates.ts`.

## Niveaux d'accès

| Niveau | Droits |
|---|---|
| Lecture | Consulter l'administration, les brouillons et le contenu |
| Écriture | Créer, modifier et publier pages, articles, médias, menus, formulaires et entrées; voir les réponses aux formulaires |
| Administrateur | Tout, dont utilisateurs, thèmes, CSS du site, réglages, collections, API, base de données et import |

Chaque route d'API déclare son niveau dans `config.access`; le serveur refuse de démarrer si une route l'oublie.

## Sauvegardes et données sensibles

- L'export JSON et les sauvegardes internes ne contiennent ni les comptes ni les réponses aux formulaires. Les sauvegardes internes ne contiennent pas non plus les images. Pour une copie complète, utilisez `mongodump` sur la base.
- Les jetons d'API sont enregistrés en clair dans MongoDB. L'administration ne les réaffiche pas et les exports les omettent, mais protégez l'accès à la base.
- Les sources d'API ne peuvent pas appeler le réseau local, sauf les serveurs nommés dans `API_ALLOW_PRIVATE_HOSTS`.
- Aucun courriel n'est envoyé quand un formulaire est rempli : les réponses se consultent dans l'administration.
