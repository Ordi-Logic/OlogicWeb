# OlogicWeb

CMS par blocs : un site public rendu par Node.js et une administration protégée, avec éditeur visuel, thèmes, données et export JSON. Le contenu, images comprises, est enregistré au choix dans MongoDB, dans une base SQLite ou dans les dossiers de l'application.

## Installation

Clonez ou décompressez le projet, puis lancez le script dans son dossier. Il vérifie les dépendances, propose d'installer celles qui manquent, prépare `.env`, puis installe le CMS en natif ou avec Docker.

```bash
./install.sh                                              # Linux
powershell -ExecutionPolicy Bypass -File .\install.ps1    # Windows
```

Sans option, le script pose ses questions. Il peut être relancé : après un `git pull`, il reconstruit le CMS sans supprimer de données.

| Linux | Windows | Effet |
|---|---|---|
| `--mode native\|docker` | `-Mode` | Type d'installation |
| `--storage files\|sqlite\|uri\|container` | `-Storage` | Dossiers de l'application, base SQLite, MongoDB existant, ou MongoDB dans un conteneur (Docker) |
| `--mongodb-uri …` | `-MongoUri` | Adresse du serveur MongoDB existant |
| `--port N` | `-Port` | Port du site (3000) |
| `--service`, `--no-service` | `-Service`, `-NoService` | Natif : démarrer ou non avec la machine |
| `-y` | `-Yes` | Aucune question : valeurs par défaut, installations acceptées |

**En natif**, le script installe au besoin Node.js, compile, puis propose le démarrage automatique : service systemd sous Linux, tâche planifiée sous Windows (PowerShell « en tant qu'administrateur », journal dans `logs\ologicweb.log`). Il n'installe pas de serveur MongoDB.

**Avec Docker**, il installe au besoin Docker et Compose (sous Windows, Docker Desktop, puis il faut le relancer). Les données sont dans des volumes Docker, et non dans le dossier `data/`.

### Commandes avec Docker

```bash
docker compose logs -f app       # journal
docker compose down              # arrêt ; les volumes sont conservés (ne pas ajouter -v)

# Redonner accès à un compte
docker compose stop app
docker compose run --rm app node apps/server/dist/reset-password.js --email adresse@exemple.com
docker compose start app
```

Pour reprendre dans Docker le dossier `data/` d'une installation native (mode fichiers, ou SQLite avec la base `data/ologicweb.db`), avant de créer un site dans le conteneur, CMS natif arrêté :

```bash
docker compose stop app
docker compose run --rm -u root -v "$PWD/data:/import:ro" app sh -c 'cp -a /import/. data/ && rm -f data/.lock && chown -R node:node data'
docker compose start app
```

### Installation manuelle

Il faut Node.js 24.7 ou plus récent. MongoDB (4.4 ou plus récent) est facultatif.

```bash
npm install
cp .env.example .env      # indiquer MONGODB_URI ou SQLITE_PATH, ou laisser vides
npm run build
npm start
```

Au premier démarrage, la console affiche une adresse `/admin/setup` et un jeton. Ils servent à créer le premier administrateur et le contenu de départ. Le jeton change à chaque démarrage tant que l'installation n'est pas faite.

### Installateur Windows

Pour un serveur ou un poste Windows (x64, Windows 10 1809 ou Server 2019 au minimum), `OlogicWeb-Setup-x.y.z.exe`, joint aux Releases, installe tout sans rien télécharger ni compiler : Node.js, OlogicWeb et un service Windows « OlogicWeb » (compte SERVICE LOCAL), démarré avec la machine.

L'assistant demande le port, le stockage (dossiers, SQLite ou MongoDB existant) et s'il faut ouvrir le pare-feu, puis affiche le jeton qui sert à créer le premier administrateur.

| Emplacement | Contenu |
|---|---|
| `C:\Program Files\OlogicWeb` | Programme |
| `C:\ProgramData\OlogicWeb` | `.env`, `data\`, `backups\`, `logs\` (réservé aux administrateurs) |

- **Réglages** : modifiez `.env`, puis `Restart-Service OlogicWeb` (PowerShell en administrateur).
- **Menu Démarrer** : administration, journaux, jeton d'installation, réinitialisation d'un mot de passe et sauvegarde.
- **Mise à jour** : lancez le nouvel installateur. Il arrête le service, sauvegarde le site, remplace le programme et redémarre. Les données restent.
- **Désinstallation** : retire le programme, le service et la règle de pare-feu, mais garde `ProgramData`.
- **Installation par `install.ps1`** : l'installateur la détecte et propose de la remplacer en reprenant ses réglages et ses données.
- **Installation silencieuse** : `/VERYSILENT /SUPPRESSMSGBOXES`, avec au besoin `/PORT=3000`, `/STORAGE=files|sqlite|mongo`, `/MONGOURI=…`, `/FIREWALL=1`, `/TELEMETRY=0`, `/IMPORT=1`.

Les sauvegardes automatiques sont actives, sur le même disque : pour les mettre à l'abri, changez `BACKUP_DIR` et donnez à SERVICE LOCAL le droit de modifier ce dossier. Le site est servi en HTTP ; pour un site public, placez devant un proxy HTTPS (IIS, Caddy) et ajoutez `TRUST_PROXY=true`. L'installateur n'est pas encore signé : Windows SmartScreen affiche un avertissement.

Pour le construire soi-même : `npm run package:windows`, puis compilez `deploy\windows\ologicweb.iss` avec [Inno Setup](https://jrsoftware.org/isinfo.php) 6.3 ou plus récent. Le workflow `.github/workflows/windows.yml` le fait à chaque Release.

## Stockage des données

Le choix se fait dans `.env` :

| | MongoDB (`MONGODB_URI`) | SQLite (`SQLITE_PATH`) | Fichiers (les deux vides) |
|---|---|---|---|
| À installer | un serveur MongoDB | rien | rien |
| Emplacement | la base indiquée | le fichier indiqué, ex. `data/ologicweb.db` | `data/`, ou le dossier `DATA_DIR` |
| Sauvegarde complète | `mongodump` | copie du fichier, CMS arrêté | copie du dossier, CMS arrêté |
| Convient à | tous les volumes, plusieurs instances | un site petit ou moyen, une seule instance | un site petit ou moyen, une seule instance |

Le démarrage affiche le mode utilisé. N'indiquez pas `MONGODB_URI` et `SQLITE_PATH` à la fois. Si l'installation vous est proposée de nouveau alors que le site existe, vérifiez ces deux valeurs : sans elles, le CMS ouvre le dossier de données.

**MongoDB.** Le compte doit pouvoir lire, écrire et créer des index dans la base choisie. Réservez une base au CMS : le navigateur de données montre toutes les collections de cette base aux administrateurs.

**SQLite.** Tout le site, images et sauvegardes internes comprises, tient dans un seul fichier ; SQLite est fourni avec Node.js. Les documents sont chargés en mémoire. Un seul processus peut utiliser la base : arrêtez le CMS avant `reset-password`, `migrate` ou `backup`, et avant d'ouvrir le fichier avec un autre outil. Pour le copier, arrêtez le CMS et prenez aussi les fichiers `-wal` et `-shm` s'il en reste. Gardez-le sur un disque local, pas sur un partage réseau. Il contient les mots de passe hachés et les jetons d'API : ne le publiez pas.

**Fichiers.** Chaque document est un fichier JSON (`data/pages/page-accueil.json`, etc.) ; les images sont dans `data/media`. Tous les documents sont chargés en mémoire. Un seul processus peut utiliser le dossier, et les fichiers ne doivent pas être modifiés à la main pendant que le CMS tourne. Ce dossier contient les mots de passe hachés et les jetons d'API : ne le publiez pas.

### Passer d'un mode à l'autre

La commande copie tout : contenu, images, comptes, réponses aux formulaires et sauvegardes internes (les utilisateurs devront se reconnecter). Elle ne modifie pas la source.

1. Arrêtez le CMS.
2. Indiquez dans `.env` la base de départ ou d'arrivée : `MONGODB_URI`, `SQLITE_PATH`, ou les deux pour passer de l'une à l'autre.
3. `npm run build`, puis `npm run migrate -- --to files`, `--to sqlite` ou `--to mongo`. La source est l'autre base indiquée, sinon les fichiers ; `--from files|mongo|sqlite` permet de la préciser.
4. Dans `.env`, ne gardez que la variable du nouveau mode (aucune pour les fichiers). Redémarrez le CMS.

Si la destination contient déjà des données, la commande s'arrête ; `--force` les remplace.

### Mise en production

- `deploy/ologicweb.service` est un exemple de service systemd ; `install.sh` en tire le service qu'il installe.
- Le serveur parle HTTP. Placez un reverse proxy HTTPS devant, puis réglez `TRUST_PROXY=true` et `PUBLIC_URL` dans `.env`. Le proxy doit transmettre `Host` et `X-Forwarded-Proto`. Sans `TRUST_PROXY`, le cookie de session n'est pas marqué `Secure` et la limite de tentatives compte tous les visiteurs ensemble.
- N'activez pas `TRUST_PROXY` si le serveur est joignable directement : un visiteur pourrait falsifier son adresse IP.

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | Serveur sur le port 3000 et administration sur http://localhost:5173/admin/, rechargés à chaque changement |
| `npm run build` | Compile l'administration et le serveur |
| `npm start` | Démarre la version compilée |
| `npm run migrate` | Copie le site d'un mode de stockage à l'autre |
| `npm run reset-password` | Redonne accès à un compte |
| `npm run backup`, `npm run restore` | Copie complète du site, et retour à une copie |
| `npm test` | Tests unitaires et d'API |
| `npm run test:e2e` | Compile, puis teste dans Chromium (`npx playwright install chromium` la première fois) |
| `npm run typecheck`, `npm run lint` | Vérifications du code |

Les tests utilisent une base MongoDB ou un dossier temporaire, jamais ceux de `.env`. Les tests d'API passent dans les trois modes ; pour les tests Chromium en mode fichiers ou SQLite : `E2E_STORE=files` ou `E2E_STORE=sqlite npm run test:e2e`.

## Organisation

```
packages/shared   schémas Zod, grille, génération du CSS, format d'export
packages/blocks   les blocs : un dossier chacun, inscrits dans src/registry.ts
apps/server       API, rendu du site, authentification, stockage, import et export
apps/admin        administration et éditeur (React)
templates/        grilles, modèles de page et thèmes fournis (JSON)
```

Les images de la médiathèque sont proposées au site en variantes WebP de 480, 960 et 1600 px, créées à la première demande (`?w=`) et choisies par le navigateur selon l'écran. Les GIF, les animations et les images externes ne changent pas ; les originaux restent accessibles.

Au téléversement, la position GPS et les autres métadonnées (appareil, date, auteur, commentaires, vignette) sont retirées des photos JPEG, PNG, WebP et AVIF, sans les recompresser; l'orientation et le profil de couleur restent. Pour les conserver, désactivez l'option dans « Réglages ». Pour les photos déjà enregistrées, « Médias » > « Nettoyer les photos » (administrateur) : c'est définitif, et une copie complète est faite d'abord si elle est configurée. Ce qui suit la fin d'une image JPEG est aussi retiré (vidéo d'une « photo animée », effet HDR de certains téléphones). Les métadonnées des documents (PDF, Word…) et des GIF ne sont pas touchées, ni celles des images d'un import. Une copie gardée par un navigateur ou un cache avant le nettoyage les contient encore.

Les variantes ne sont ni sauvegardées ni migrées : elles sont recréées au besoin.

« Médias » > « Remplacer » met un nouveau fichier du même type sous la même adresse, avec le même nom : tout ce qui le cite suit. L'ancien contenu est perdu. Les pages du site ajoutent `?v=…` à l'adresse d'un fichier remplacé, et les navigateurs gardent un média une heure avant de vérifier s'il a changé. Exception : un lien direct ouvert avant cette version du CMS a pu être mis en cache pour un an; ce navigateur peut montrer l'ancien fichier jusque-là.

Le même composant React affiche un bloc dans l'éditeur et sur le site. Les visiteurs reçoivent du HTML et du CSS, sans React.

### Ajouter un bloc

1. Créez `packages/blocks/src/mon-bloc/index.tsx` avec `defineBlock` (prenez `separator` comme exemple simple).
2. Décrivez ses propriétés (`schema`), ses valeurs de départ (`defaults`), ses champs d'édition (`fields`) et son affichage (`render`).
3. Inscrivez-le dans `packages/blocks/src/registry.ts`.

La palette, l'inspecteur, la validation et le rendu suivent sans autre changement. Une propriété qui contient du HTML doit figurer dans `htmlProps` pour être nettoyée par le serveur ; `liste.champ` (ex. : `items.answer`) vise un champ de chaque élément d'une liste saisie avec un champ de type `items`.

Dans le bloc Images, « Agrandir au clic » ouvre la photo en plein écran avec sa légende; on passe aux autres images du bloc aux boutons, aux flèches du clavier ou en glissant. Une image qui a un lien garde son lien, et sans JavaScript le clic ouvre simplement l'image.

« Médias » indique pour chaque fichier où il est utilisé (brouillons, corbeille et CSS compris) et le rappelle avant une suppression. « Inutilisé » reste une indication : une adresse venue d'une API externe ou citée hors du site n'est pas vue, et les anciennes versions publiées d'une page ne comptent pas.

Le bloc Carrousel fait défiler des images, à la main (boutons, points ou glissement) ou automatiquement, toutes les 2 à 30 secondes. Le défilement automatique se met en pause au survol et lors de la navigation au clavier ; il ne démarre pas si le visiteur a demandé moins d'animations. Les images peuvent venir d'une collection ou d'une API.

Le bloc Partage propose des liens vers Facebook, X, LinkedIn, Bluesky, WhatsApp et le courriel, plus la copie du lien. Aucun script de ces réseaux n'est chargé. Les liens reprennent l'adresse de la page affichée ; derrière un reverse proxy, réglez `PUBLIC_URL`. Placé dans le pied de page, le bloc apparaît aussi sur les articles.

Les logos sont dessinés dans le bloc : les liens sont des boutons ronds sans texte.

Le bloc Tableau affiche jusqu'à 1000 lignes d'une collection ou d'une API. La recherche, les filtres, le tri par les en-têtes et les pages fonctionnent dans le navigateur ; sans JavaScript, toutes les lignes sont affichées.

Le bloc Vidéo accepte les adresses YouTube, Vimeo et les fichiers MP4 ou WebM. Le lecteur YouTube ou Vimeo n'est chargé qu'au clic du visiteur ; ces domaines et OpenStreetMap sont les seuls autorisés en cadre par la politique de sécurité (`apps/server/src/app.ts`).

Le bloc Carte et coordonnées affiche une adresse, un téléphone, un courriel, des horaires et un plan OpenStreetMap. La position se saisit en latitude et longitude, ou en collant une adresse openstreetmap.org ; l'adresse postale n'est pas convertie en position. Le plan n'est chargé qu'au clic du visiteur, sauf si « Afficher le plan automatiquement » est activé : chaque visiteur de la page contacte alors OpenStreetMap, ce qu'il convient d'indiquer dans la politique de confidentialité.

Le bloc Documents à télécharger propose des fichiers de la médiathèque (PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP ou ZIP, 15 Mo au maximum), avec leur type et leur taille. Ils peuvent aussi venir d'une collection ou d'une API. L'adresse d'un fichier est publique, comme celle d'une image : réserver le bloc aux membres masque le lien, pas le fichier.

Le bloc Annonce affiche un bandeau (information, avertissement ou urgent), avec un lien facultatif. « Afficher à partir du » et « Jusqu'au (inclus) » sont facultatifs. Hors période, le bloc est retiré du site et de la recherche ; il reste visible dans l'éditeur, avec une mention. Placé dans l'en-tête, il apparaît sur tout le site.

Le bloc Agenda liste des événements par date. Un événement reste affiché jusqu'à sa date de fin (ou sa date) incluse ; sans titre ou sans date, il n'est pas affiché. « Montrer les événements passés » les ajoute à la suite, du plus récent au plus ancien. « Ajouter au calendrier » fournit un fichier `.ics`, en heure locale sans fuseau. Les événements peuvent venir d'une collection ou d'une API : les passés sont écartés avant la limite de la source, parmi 1000 lignes au plus.

Pour ces deux blocs, les jours sont ceux du fuseau du site.

Le bloc Jauge d'objectif montre la progression d'une collecte ou d'une campagne : montant atteint, objectif, en dollars, en euros ou en nombre avec son unité. La barre s'arrête à 100 %, le pourcentage non. Après « Jusqu'au (inclus) », il affiche « Campagne terminée » et retire son bouton. Les montants se saisissent à la main ou viennent d'une collection ou d'une API (première ligne).

Le bloc Compte à rebours vise une date et une heure choisies, ou la prochaine activité, dont il reprend le titre, le lieu et la page. L'heure est celle du fuseau du site ; sans heure, la date est atteinte au début de la journée (une activité sans heure n'est donc plus la « prochaine » le jour même). Le site affiche les jours, heures et minutes ; sans JavaScript, les jours restants.

Le bloc Commanditaires classe les logos en trois niveaux (Or, Argent, Bronze). Le nom est nécessaire : il remplace le logo absent et le décrit aux lecteurs d'écran. Après sa date de fin, une commandite disparaît du site, mais reste dans l'éditeur. Depuis une source, le niveau peut être écrit « or », « argent » ou « bronze » (ou en anglais) ; sinon, c'est bronze.

Le bloc Chronologie présente des étapes sur une ligne verticale, dans l'ordre saisi. Le repère est un texte libre : « 1985 », « Septembre », « 9 h ».


### Formulaires

Le bloc Formulaire s'affiche dans la page, ou sous la forme d'un bouton ou d'un lien qui l'ouvre dans une fenêtre (réglage « Affichage »). Sans JavaScript, le formulaire reste affiché dans la page.

Dans l'éditeur d'un formulaire, « Bloquer les envois automatiques (captcha) » ajoute une vérification invisible : à l'envoi, le navigateur résout un petit calcul que le serveur contrôle, sans service tiers ni clé. Elle arrête les robots simples, pas une attaque qui vise le site, et demande JavaScript. Elle s'ajoute au champ piège et à la limite de 8 envois par minute.

### Sondages

Dans « Sondages », créez un sondage d'une ou plusieurs questions (choix unique, choix multiples, liste déroulante, texte court ou long), puis placez le bloc **Sondage** dans une page ou un article. Chaque sondage a aussi sa page, `/sondages/<identifiant>`.

Chaque sondage règle **qui peut voter** (les membres connectés ou tout le monde), **quand les résultats sont montrés** (après avoir voté, après la clôture ou jamais) et la fin du vote (case « Vote ouvert » ou dernier jour). Un sondage publié seulement dans du contenu réservé reste réservé aux membres.

- Un membre vote une fois par compte.
- Un visiteur vote une fois par navigateur, grâce à un témoin `ol_poll_…` conservé un an, après la vérification anti-robot (JavaScript requis). Effacer ses témoins ou changer de navigateur permet de voter de nouveau : ne vous en servez pas pour une décision qui engage.
- Le vote est définitif. Les votes ne gardent ni le nom ni l'adresse IP; les réponses en texte libre ne paraissent que dans l'administration.

Une fois des votes reçus, on peut ajouter des questions ou des choix, mais pas retirer ni renommer ceux qui existent : « Remettre à zéro », dans les résultats, efface d'abord les votes. Les votes, comme les réponses aux formulaires, ne sont pas dans l'export JSON.

### Commentaires

Dans « Réglages », « Commentaires sous les articles » choisit qui peut commenter : personne (au départ), les personnes connectées, ou tout le monde avec un nom, un courriel et la vérification anti-robot (JavaScript requis). « Fermer les commentaires », dans la fiche d'un article, arrête les nouveaux envois sans retirer ceux qui sont approuvés.

Rien ne paraît sans approbation, dans « Commentaires » (gestionnaire du site web), où l'on approuve ou supprime. Aucun avis n'est envoyé : la page est à consulter. Le texte est affiché tel quel, sans mise en forme ; le courriel n'est jamais montré sur le site. Au-delà de 500 commentaires en attente, les envois sont refusés. Effacer un article de la corbeille efface ses commentaires. Ils sont dans la copie complète, pas dans l'export JSON.

### Activités et inscriptions

Dans l'administration, la section « Activités » regroupe les activités, les [présences](#présences) et leurs rapports. Les activités se créent dans « Activités » : date, lieu, nombre de places (0 : illimité), dernier jour pour s'inscrire, et qui peut s'inscrire (les membres seulement, ou tout le monde avec un nom et un courriel). Pour les afficher, réglez « Origine des événements » d'un bloc Agenda sur « Activités ». Chaque activité a sa page `/activite/identifiant`. Les activités réservées aux membres sont visibles de tous ; seule l'inscription est réservée.

« Répéter », dans la fiche d'une activité, crée les suivantes chaque semaine ou aux deux semaines jusqu'au jour choisi, 52 au plus à la fois; les dates à sauter (congés) se décochent. Les copies reprennent les réglages et les traductions, avec la date de fin et le dernier jour d'inscription décalés d'autant, mais sans les inscriptions. Chacune est ensuite indépendante : un changement de lieu se fait sur chacune. Une activité de même titre, date et heure n'est pas créée en double.

Chaque inscription peut porter un numéro de téléphone et une note, tous deux facultatifs. « Personnes par inscription (maximum) » permet d'inscrire un groupe (1 par défaut : le nombre n'est pas demandé). Les places se comptent en personnes ; un groupe n'est jamais divisé : s'il n'entre pas au complet, il attend, et un groupe plus petit inscrit après lui peut passer devant. Pour modifier son inscription, il faut l'annuler et s'inscrire de nouveau.

Quand les places sont prises, les inscriptions suivantes vont sur la liste d'attente. Une annulation, le retrait d'un inscrit ou l'ajout de places fait monter les plus anciennes qui y entrent, tant que l'activité n'est pas terminée. L'administration liste les inscrits et les exporte en CSV. Supprimer une activité efface ses inscriptions.

Dans la fiche d'une activité, « Formulaire d'inscription » ajoute des questions (30 au plus), avec les mêmes types de champs que les formulaires : texte, liste déroulante, choix unique ou multiples, case à cocher, date, nombre, etc. Elles s'ajoutent au nom, au courriel, au téléphone et à la note, se traduisent dans la seconde langue, et les réponses paraissent dans la liste des inscrits et le CSV. Retirer un champ masque les réponses déjà reçues pour ce champ. « Répéter » copie les champs.

Avec un serveur SMTP et `PUBLIC_URL`, chaque personne reçoit une confirmation avec un lien d'annulation. Sans eux, seul un compte connecté peut annuler lui-même. Un visiteur sans compte a besoin de JavaScript (vérification anti-robot). Son adresse n'est pas confirmée avant l'inscription : quelqu'un peut inscrire l'adresse d'autrui, qui peut annuler avec le lien reçu.

**Carte.** La page d'une activité à venir propose la carte et l'itinéraire quand son lieu est reconnu ; sinon, rien n'est affiché. Le serveur envoie le texte du lieu à OpenStreetMap ([Nominatim](https://operations.osmfoundation.org/policies/nominatim/)) et garde la réponse ; la carte n'est chargée qu'au clic du visiteur. Écrivez une adresse complète, avec la ville : un nom vague peut rester introuvable, ou désigner un homonyme ailleurs. La localisation a lieu à la visite de la page ; après une panne, elle peut tarder d'une dizaine de minutes. `GEOCODING=false` la désactive.

L'adresse `activite` est réservée.

**Calendrier abonnable.** `/calendrier.ics` (`/en/calendrier.ics` dans la seconde langue) donne les activités à venir et celles des 90 derniers jours, pour Google Agenda, Apple Calendrier ou Outlook : un changement de date ou de lieu suit, au rythme où le logiciel relit l'adresse (quelques heures à une journée pour Google). Le bloc Agenda relié aux activités propose l'abonnement quand « Proposer « Ajouter au calendrier » » est coché. Réglez le fuseau horaire dans « Réglages » : les heures sont alors converties à partir de celui-ci. Sans lui, elles sont données telles quelles, sans fuseau, et certains logiciels peuvent les lire comme des heures universelles. Cette adresse est publique, comme les activités. Derrière un reverse proxy, réglez `PUBLIC_URL`.

« Rappel par courriel » (aucun, la veille, 2 ou 7 jours avant) rappelle l'activité aux inscrits confirmés, à partir de 8 h dans le fuseau du site : titre, date, heure, lieu et lien d'annulation. Il faut un serveur SMTP et `PUBLIC_URL`. Qui s'inscrit, ou monte de la liste d'attente, une fois le jour du rappel arrivé n'en reçoit pas. Chaque personne le reçoit une fois, et de nouveau si la date de l'activité change. Un désabonnement ne l'arrête pas. Les rappels partagent la file des courriels groupés et passent avant eux; après 5 échecs de suite, ils attendent 15 minutes (les messages en échec ne sont pas renvoyés).

#### Google Agenda

Les événements d'un agenda Google peuvent être importés comme activités. Rien n'est écrit dans Google, et aucun projet Google Cloud n'est nécessaire.

1. Dans Google Agenda, ouvrez les paramètres de l'agenda, section « Intégrer l'agenda », et copiez l'**adresse secrète au format iCal**.
2. Dans « Réglages » du CMS, section « Google Agenda », collez-la et choisissez « Connecter » (administrateur).
3. Dans « Activités », activez « Inscriptions ouvertes » sur les événements voulus.

**Tous les événements non privés paraissent sur le site** : utilisez un agenda réservé aux activités publiques. L'adresse secrète donne accès à tout l'agenda ; le CMS ne la réaffiche jamais. Si elle fuit, réinitialisez-la dans Google et collez la nouvelle.

La synchronisation a lieu toutes les 15 minutes, ou avec « Synchroniser maintenant ». Elle importe les dates des 12 prochains mois, 200 au plus ; les activités passées ne changent plus.

- Le titre, les dates, l'heure, le lieu et la description se modifient dans Google ; les réglages d'inscription, les traductions et les inscrits restent dans le CMS.
- Une activité importée a les inscriptions fermées et réservées aux membres. Chaque date d'un événement récurrent est une activité distincte.
- Un événement supprimé, annulé ou rendu privé disparaît. S'il a des inscrits, l'activité est gardée, retirée du site et marquée « Annulée » : avisez-les par « Courriels », aucun avis n'est envoyé d'office, pas plus que lors d'un changement de date.
- Une activité saisie à la main avec le même titre, la même date et la même heure est rattachée à l'événement, sans doublon.
- Si l'agenda ne peut pas être lu, rien ne change et l'erreur s'affiche dans les réglages.

### Présences

Fonction Pro. « Présences » (`/admin/presences`), pensé pour le téléphone, liste les activités dont les inscriptions sont ouvertes ou qui ont des inscrits, celles du jour d'abord. Sur la feuille d'une activité, on marque présente chaque inscription, en entier ou personne par personne pour un groupe, on cherche par nom ou courriel, et, à partir du jour de l'activité, on ajoute les personnes venues sans s'inscrire (même si elle est complète). Marquer présente une personne en liste d'attente confirme son inscription. Les bénévoles ont le rôle « Présences » ; ils voient les noms et les courriels, pas les notes ni les réponses au formulaire.

**Code QR.** Les courriels de confirmation et de rappel donnent un lien vers un code d'entrée (SMTP et `PUBLIC_URL` requis) ; un membre connecté le voit aussi sur la page de l'activité. Scanné avec l'appareil photo du téléphone d'un bénévole connecté, il ouvre la feuille sur cette personne.

**Rapports de présence.** Sur une période, par activité : inscrits, présents, absents, personnes venues sur place et taux de présence. Un clic sur une activité montre sa liste. Export en PDF ou en CSV.

Une seule présence est notée par inscription, même pour une activité de plusieurs jours, et l'écran demande une connexion réseau.

### Courriels aux membres

Dans « Courriels », un administrateur écrit un message en texte simple, ou reprend le titre, le résumé et le lien d'un article, puis l'envoie à tous les membres actifs, aux abonnés de l'[infolettre](#infolettre) ou aux inscrits d'une activité. Il faut un serveur SMTP et `PUBLIC_URL`. « M'envoyer un essai » montre le message tel qu'il partira.

Les messages partent un à un, environ 20 par minute, et reprennent après un redémarrage sans doublon (un message en cours au moment de l'arrêt peut être perdu). Après 5 échecs de suite, l'envoi s'arrête ; « Reprendre » continue avec les destinataires restants, sans réessayer les échecs. Votre fournisseur peut imposer sa propre limite quotidienne.

Les messages aux membres portent un lien de désabonnement ; chacun peut aussi changer son choix dans « Mon compte ». Les messages aux inscrits d'une activité (un changement d'heure, par exemple) leur parviennent même après un désabonnement. L'adresse `courriels` est réservée.

Les activités, les inscriptions, les envois et les désabonnements sont dans la copie complète, pas dans l'export JSON.

### Infolettre

Fonction Pro. Placez le bloc **Infolettre** dans une page ou le pied de page. Il ne paraît sur le site qu'avec un serveur SMTP et `PUBLIC_URL`, et le visiteur a besoin de JavaScript (vérification anti-robot).

L'abonnement n'est actif qu'après un clic sur la page ouverte par le lien reçu, valable 48 heures. La réponse est la même que l'adresse soit déjà abonnée ou non, et une même adresse ne reçoit pas deux demandes en moins de 15 minutes.

Dans « Courriels », choisissez « Abonnés à l'infolettre » comme destinataires. La liste des abonnés s'y consulte, s'exporte en CSV et permet de retirer une adresse. Chaque message porte un lien de désabonnement, qui retire l'adresse et arrête aussi les messages aux membres ; confirmer un nouvel abonnement annule ce désabonnement. Les abonnés sont dans la copie complète, pas dans l'export JSON. Selon la loi qui vous concerne, indiquez cet usage des adresses dans votre politique de confidentialité.

### Blocs modèles

Un bloc modèle est un format réutilisable, fait de un ou plusieurs blocs, avec des champs à remplir : par exemple une activité dont seuls la date, l'heure et le lieu changent. Dans « Blocs modèles », créez-le, ajoutez ses champs (texte, texte long, date, heure, liste de choix ou image), composez-le dans l'éditeur visuel et écrivez `{{nom}}` là où la valeur doit paraître, puis « Enregistrer ». Le nom d'un champ prime sur la variable du site de même nom.

Un champ image ne s'écrit pas dans les textes : choisissez, dans ses réglages, l'image du modèle qu'il remplace (bloc Images, carrousel, carte, image de fond d'un bandeau…). À l'insertion, choisissez une image de la médiathèque ; sans choix, l'image du modèle est gardée. Le texte alternatif reste celui du modèle : pour le changer aussi, ajoutez un champ texte et écrivez `{{nom}}` dans le texte alternatif.

Dans une page, choisissez le bloc modèle dans la palette : son formulaire s'ouvre à l'insertion, et les valeurs restent modifiables ensuite. Dans un article, ajoutez-le à la liste des blocs.

La case « Mettre à jour les blocs déjà insérés » décide du sort des blocs : cochée, ils suivent le modèle ; décochée, chacun garde le format du moment de son insertion, et « Reprendre le modèle actuel » le met à jour à la demande. Dans une page ou un article, « Personnaliser ce bloc seulement » donne à un bloc sa propre copie : ses textes, images et liens se modifient alors sur place (et un de ses éléments peut être retiré), sans toucher au modèle ni aux autres publications. Changer la case ne touche pas les blocs déjà insérés. Un modèle suivi par des blocs ne peut pas être supprimé. Un bloc modèle ne peut pas en contenir un autre, et les champs ne remplacent pas les liens ni les fonds réglés dans l'onglet Style.

### Articles

Le texte d'un article est une liste de blocs placés l'un sous l'autre. « Aperçu » enregistre le brouillon et l'affiche avant publication. Un article écrit avec une version antérieure s'ouvre comme un seul paragraphe.

Chaque enregistrement d'un article publié garde une version, 50 au plus. « Versions » les liste; « Reprendre » remet le titre, le résumé, l'image principale et le texte d'une version dans l'éditeur, sans rien publier : l'article en ligne ne change qu'au clic sur « Mettre à jour » (« Repasser en brouillon » le retire du site). L'adresse, les catégories, l'auteur et les dates restent ceux d'aujourd'hui. Comme celles des pages, ces versions sont dans la copie complète, pas dans l'export JSON.

**Flux RSS.** `/rss.xml` donne les 30 derniers articles en ligne, et `/categories/adresse/rss.xml` ceux d'une catégorie et de ses sous-catégories (`/en/…` dans la seconde langue). Chaque entrée porte le titre, le résumé, la date et le lien, pas le texte complet. Les navigateurs et les lecteurs de flux trouvent ces adresses dans les pages du site. Un menu ou un bouton peut aussi les pointer.

Un article publié peut avoir une période de mise en ligne : « Mise en ligne à partir du » et « Jusqu'au (inclus) », chacun facultatif. Les jours sont ceux du fuseau du site. En dehors de cette période, l'article est « Programmé » ou « Expiré » dans l'administration : son adresse répond 404 et il disparaît des listes, des menus, des catégories, de la recherche et du plan du site, sans rien à relancer. Un article programmé est daté du jour de sa mise en ligne, sauf si une date de publication est saisie.

### Corbeille

Une page ou un article supprimé va dans « Corbeille » pendant 30 jours, puis est effacé, versions comprises. « Restaurer » le remet en brouillon : rien n'est republié sans « Publier ». Si son adresse a été reprise, il reçoit un suffixe (`-2`). Un bloc modèle suivi par un élément de la corbeille ne peut pas être supprimé.

Les autres suppressions (images, menus, formulaires, etc.), celles faites dans « Base de données » et l'import « Remplacer tout le contenu » sont définitifs. La copie complète inclut la corbeille, mais pas l'export JSON.

### Menus et catégories

« Menus » présente la liste des menus ; chacun s'ouvre pour être configuré. Un élément pointe vers une page, une catégorie d'articles ou une adresse libre, et peut avoir des sous-éléments sur deux étages. Dans un menu horizontal, « Présentation du sous-menu » offre six choix : liste déroulante ; liste détaillée (avec les descriptions) ; panneau en colonnes, où chaque sous-élément qui a des liens forme une colonne titrée ; méga menu (un panneau sur toute la largeur de la barre) ; cartes avec images ; onglets latéraux (les sous-éléments à gauche, leurs liens à droite). Chaque lien peut avoir une description, et la description de l'élément principal sert de titre au panneau, au méga menu, aux cartes et aux onglets. Une carte affiche l'« Image de la carte » de son élément ou, pour un article, sa couverture. Un élément « Catégorie » peut aussi placer ses sous-catégories en sous-menu (« Sous-catégories en sous-menu »), avec leurs descriptions. « Visible par » montre un élément à tout le monde, aux seules personnes connectées ou aux seuls visiteurs. Dans l'éditeur, le chevron d'un élément le réduit à une ligne ; « Tout réduire » donne le plan du menu entier. Au toucher et au clavier, les sous-menus s'ouvrent avec le chevron ; sur mobile, tout est déplié (sauf en accordéon).

Les catégories ont deux niveaux au plus, et un article peut en avoir plusieurs. Chacune a sa page `/categories/adresse`, qui comprend les articles de ses sous-catégories. Dans un menu, un élément « Catégorie » est un simple lien, ou un sous-menu de ses articles récents (« Articles en sous-menu »), regroupés par sous-catégorie. Au démarrage, une catégorie saisie en texte par une version antérieure devient une vraie catégorie. L'adresse `categories` est réservée : renommez avant la mise à jour une page qui la porterait.

Le bloc Menu règle aussi l'apparence : « Ouverture des sous-menus » (au survol ou au clic ; au clic, un libellé qui a une adresse reste un lien et le chevron ouvre), « Alignement des liens », « Style des liens » (souligné, pastille, encadré, séparateurs), « Fond des sous-menus » et « Cadre des sous-menus ». Un menu vertical peut garder ses sous-menus dépliés, les replier en accordéon (la branche de la page courante reste ouverte) ou les ouvrir en volet sur le côté.

Le bloc Menu peut afficher un logo (« Logo ») à gauche de la barre, avec ou sans le nom du site ; il mène à l'accueil.

Le bloc Menu peut afficher une icône de compte (« Icône de compte ») : connexion et inscription pour un visiteur ; profil, déconnexion et, pour l'équipe, administration pour une personne connectée.

Le bloc Connexion affiche un formulaire (ou un lien) pour s'identifier, puis le nom, « Mon compte » et « Se déconnecter ».

### Barres latérales

« Pages » liste, avec l'en-tête et le pied de page, une barre latérale gauche et une droite. Une barre publiée paraît sur toutes les pages, sauf celles qui la masquent ; les visiteurs peuvent la replier et changer sa largeur. Un menu vertical y peut présenter ses sous-menus en « Sections titrées ». Leurs couleurs se règlent dans l'onglet « Composants » d'un thème.

### Recherche

La page `/recherche` cherche dans les pages et les articles publiés ; le bloc Recherche, à placer par exemple dans l'en-tête, y mène. Elle fonctionne sans JavaScript. Tous les mots saisis doivent être présents, sans égard aux accents ni à la casse, et un mot trouvé dans le titre fait remonter le résultat. Un visiteur anonyme ne trouve que ce qu'il peut voir : ni page, ni section, ni bloc réservé, ni brouillon.

Ne sont pas cherchés : l'en-tête, le pied de page, les pages exclues des moteurs de recherche, les textes des blocs Menu, Connexion et Partage, et les données liées (collections et API). Il n'y a pas d'index : chaque demande parcourt le contenu, ce qui convient à un site petit ou moyen. La page est limitée à 30 demandes par minute et par visiteur (voir `TRUST_PROXY` derrière un reverse proxy).

L'adresse `recherche` est réservée : renommez avant la mise à jour une page qui la porterait.

### Redirections

Quand l'adresse d'une page, d'un article ou d'une catégorie publié change, l'ancienne est redirigée (301) vers la nouvelle. La redirection suit le contenu d'un renommage à l'autre ; si la cible est dépubliée ou supprimée, l'ancienne adresse répond 404. Une page en ligne l'emporte toujours sur une redirection. Un changement fait dans « Base de données » ou par un import n'en crée pas.

« Redirections » liste aussi les 100 adresses introuvables les plus demandées, parmi 500 au plus. Un administrateur peut les rediriger, vers le site ou vers l'extérieur, par exemple après la reprise d'un ancien site.

### Administration simplifiée

Les personnes qui modifient le site arrivent sur un **tableau de bord** : raccourcis vers les tâches courantes et liste « Pour bien démarrer ». Les écrans avancés (Modèles de page, Blocs modèles, Collections, API externes, Base de données, Redirections, Import et export, Licence) sont cachés dans le menu ; « Tout afficher » les ramène. Dans l'éditeur, la case **Réglages avancés** ajoute les onglets Disposition, Données et CSS et tous les réglages de style. Ces deux choix sont gardés dans le navigateur. Après la première publication d'une page absente des menus, l'éditeur propose de l'ajouter à un menu. Les « Réglages » sont répartis en onglets, et la langue du site se choisit dans une liste. Sur un téléphone, l'éditeur montre un panneau à la fois (Ajouter, Aperçu de la page, Réglages) et l'aperçu prend la largeur du téléphone ; les modifications restent valables pour tous les écrans.

### Copier et coller des blocs

Dans l'éditeur, « Copier » (ou Ctrl+C, ⌘C) sur le bloc ou la section choisis, puis « Coller » (Ctrl+V) dans la même page, une autre page, un article ou un bloc modèle. Un bloc se colle sous le bloc choisi, ou dans la section choisie; une section, après la section choisie; sans choix, à la fin. Le contenu, le style, le CSS et les données liées suivent; la disposition propre à la tablette et au mobile d'un bloc seul n'est pas reprise. Un article ne prend que les blocs qu'il accepte, sans leurs données liées. La copie est gardée dans le navigateur jusqu'à la suivante.

Dans les réglages d'une section, « Section réductible » laisse les visiteurs l'ouvrir et la fermer en cliquant son « Titre affiché » ; elle est fermée au départ, sauf si « Ouverte au départ » est cochée. L'éditeur la montre toujours dépliée. Une ancre qui vise son contenu l'ouvre, et elle fonctionne sans JavaScript.

### Blocs en erreur

Un bloc qui ne peut pas être affiché (donnée abîmée dans le stockage, défaut d'un bloc) est laissé vide sur le site et noté dans le journal; le reste de la page s'affiche. Dans l'éditeur, un encadré le remplace et permet de le supprimer. « Vérification » le signale.

### Travail en cours et modifications concurrentes

Quitter un article, un menu, un formulaire, une activité, une catégorie, un thème, un bloc modèle ou les réglages avec des modifications non enregistrées demande une confirmation. Ctrl+S (⌘S) enregistre. Si quelqu'un d'autre a enregistré le même contenu entre-temps, rien n'est écrasé sans accord : « Recharger » affiche sa version, « Écraser » garde la vôtre. Une session expirée ouvre la connexion par-dessus l'écran, sans perdre la saisie.

Avec l'API, l'envoi de `updatedAt` dans un `PUT` active ce contrôle (réponse 409) ; sans lui, le dernier envoi l'emporte.

### Vérification du site

« Vérification » liste, dans le contenu publié, les blocs en erreur, les liens internes brisés, les éléments de menu masqués, les boutons sans lien, les images supprimées de la médiathèque, les images sans description et les pages sans description. Chaque ligne mène au contenu à corriger. Les liens vers d'autres sites et les données liées ne sont pas testés.

### Statistiques

« Statistiques » montre les pages vues, les visites (arrivées sans provenance ou depuis un autre site), les pages les plus vues et les sites de provenance, sur 7 jours, 30 jours ou 12 mois. Le serveur compte lui-même : ni témoin, ni adresse IP, ni service externe, et donc pas de nombre de visiteurs uniques. Les personnes connectées, les aperçus et les robots qui s'annoncent ne sont pas comptés ; un robot qui se fait passer pour un navigateur l'est.

Les compteurs sont écrits chaque minute et à l'arrêt, puis gardés 13 mois. La mesure se désactive dans « Réglages ». Les statistiques et les redirections sont dans la copie complète, pas dans l'export JSON.

### Variables dans les textes

Écrivez `{{nom}}` dans le texte d'un bloc, ou choisissez la variable dans la barre d'outils de l'éditeur de texte. Fournies : `date`, `heure`, `jour`, `mois`, `annee`, `site`, `page` et `visiteur` (nom de la personne connectée, vide sinon). Vos propres variables et le fuseau horaire se règlent dans « Réglages ». Elles s'appliquent aussi au titre, au résumé et au texte des articles (`page` y désigne le titre de l'article). Les variables ne s'appliquent ni aux liens et images des blocs, ni aux données liées. L'heure est celle du chargement de la page.

### Thèmes

L'onglet « Réglages » d'un thème fixe les couleurs, les polices et les mesures. L'onglet « Composants » ajuste les champs de formulaire, les boutons, les cartes et blocs, les titres et liens, l'en-tête, le menu et le pied de page ; l'aperçu « Composants » les montre tous. Un réglage « Par défaut » suit les réglages généraux. Les réglages choisis deviennent des variables CSS `--ol-…` ; un réglage choisi l’emporte sur le CSS du site (sauf sur une règle `!important`). La liste se trouve dans `packages/shared/src/parts.ts`.

### Ajouter un modèle de page ou un thème fourni

Exportez-le depuis l'administration, déposez le fichier dans `templates/pages` ou `templates/themes`, puis ajoutez-le aux listes de `apps/server/src/templates.ts`. Les thèmes fournis ne sont pas copiés dans le site à l'installation (sauf celui qui est actif) : ils apparaissent sous « Thèmes disponibles » dans l'administration, d'où on les ajoute pour les activer ou les modifier.

## Langues

L'administration, l'espace membre, les messages du serveur et les textes des blocs existent en français et en anglais.

- **Administration** : chaque personne choisit sa langue dans « Mon compte » ou sur l'écran de connexion. Par défaut, celle du navigateur.
- **Site** : la « Langue du site » (Réglages) est la langue principale. La case « Site bilingue » ajoute l'autre, sous `/en/…` (ou `/fr/…`), avec son nom de site, sa description et ses variables. Le bloc **Sélecteur de langue** passe d'une version à l'autre.
- **Pages, articles, menus, blocs modèles** (en-tête et pied de page compris) : « Créer la traduction », depuis la liste ou l'éditeur, fait une copie non publiée, liée à l'original. Une même adresse peut servir dans les deux langues.
- **Catégories, formulaires, entrées de collections** : les textes traduits se saisissent dans le même écran que l'original.

Quand une traduction manque, l'en-tête, le pied, les menus et les blocs modèles de la langue principale sont affichés; une page ou un article non traduit répond « introuvable » sous le préfixe, et les liens de menu mènent à l'original.

Un original ne peut pas être supprimé tant qu'il a une traduction, et la langue principale ne change pas tant que le site en contient. Les adresses `fr` et `en` sont réservées.

Ne sont pas traduits : les messages des commandes en console, les données des API externes et le contenu de départ, en français.

### Ajouter un texte à l'interface

Le texte français sert de clé : `tr('Enregistrer')` dans l'administration, `createT(ctx.lang)('Rechercher')` dans un bloc. Sa traduction s'ajoute dans [packages/shared/src/i18n/en/](packages/shared/src/i18n/en/); une clé absente est une erreur de `npm run typecheck`.

## Mises à jour

Dans Réglages, un administrateur peut vérifier s'il existe une Release plus récente sur GitHub. La demande part du serveur, seulement au clic. La mise à jour reste manuelle : sauvegardez, puis `git pull` et relancez `install.sh` ou `install.ps1` (ou `npm install`, `npm run build` et redémarrez le CMS).

Pour annoncer une version : changez `version` dans `package.json`, puis publiez une Release dont l'étiquette porte le même numéro (`v0.2.0`). Les préversions et les brouillons sont ignorés.

## Licence

| | Community | Pro | Pro multisite |
|---|---|---|---|
| Prix (CAD, avant taxes) | 0 $ | 249 $ une fois | 699 $ une fois |
| Mises à jour Pro et soutien | communauté | 12 mois, puis 99 $/an | 12 mois, puis 249 $/an |
| Installations | 1 | 1 en production et 1 d'essai | 5 sites et leurs essais |

**Community** comprend le site complet : pages, blocs, articles, thèmes, menus, recherche, deux langues, formulaires, sondages, commentaires, activités avec inscription et liste d'attente, calendrier, statistiques, double authentification, sauvegardes, export et migration. Le site affiche « Propulsé par OlogicWeb ».

**Pro** ajoute l'espace membre, les courriels aux membres et aux inscrits, l'infolettre, les activités avancées (questions ajoutées, inscription de groupe, rappels, répétition, présences) et l'import d'un agenda Google et la [boutique](#boutique), et retire la mention. Sans Pro, rien n'est effacé : le contenu réservé reste caché, les comptes membres existants se connectent toujours, les inscrits peuvent annuler et les destinataires se désabonner.

La licence Pro n'expire pas. Elle couvre les versions publiées pendant la période de mises à jour : une version plus récente, installée après, verrouille les fonctions Pro jusqu'au renouvellement. Une licence à échéance (essai, entente) garde ses fonctions 14 jours de plus.

Dans « Licence » (administrateur), collez la clé reçue : elle est vérifiée sur le serveur, sans Internet. Elle peut aussi être attribuée en ligne à partir de l'identifiant d'instance affiché sur la même page.

**Données envoyées.** Au démarrage puis chaque jour, une fois le premier compte créé, le CMS envoie à `LICENSE_SERVER_URL` un identifiant aléatoire, sa version, le type d'installation, le processeur, la mémoire, le système et la clé de licence. Ni nom, ni courriel, ni adresse du site, ni contenu; le serveur voit l'adresse IP d'envoi. Coupez l'envoi dans « Licence », à l'installation ou avec `TELEMETRY=false`. `npm run dev` ne l'envoie pas.

L'utilisation d'OlogicWeb est soumise aux [conditions d'utilisation](LICENSE.md).

## Niveaux d'accès

Un compte peut avoir plusieurs rôles, cochés dans « Utilisateurs ». Les rôles sont hiérarchisés : chacun donne aussi ce que donnent ceux placés sous lui.

```
Administrateur
├─ Gestionnaire du site web
│  └─ Lecture
├─ Gestionnaire de la boutique
│  └─ Remise à la porte
└─ Gestionnaire d'activités
   └─ Présences
Membre du site (ne se cumule pas)
```

| Rôle | Droits |
|---|---|
| Administrateur | Tout, dont utilisateurs, thèmes, CSS du site, réglages, collections, API, base de données et import |
| Gestionnaire du site web | Créer, modifier et publier pages, articles, catégories, médias, menus, formulaires, sondages et entrées; voir les réponses aux formulaires et les résultats des sondages |
| Lecture | Consulter l'administration, les brouillons et le contenu |
| Gestionnaire de la boutique | Toute [la boutique](#boutique) : produits, commandes, rapports, codes promo, réglages et paiements. Ajouter des images à la médiathèque. Aucune modification du site |
| Remise à la porte | Seulement l'écran [de remise](#boutique) et son compte : voir le nom et le courriel des acheteurs, noter les remises et marquer une commande payée |
| Gestionnaire d'activités | Activités, inscriptions et rapports de présence. Ajouter des images à la médiathèque. Aucune modification du site |
| Présences | Seulement l'écran [des présences](#présences) et son compte : voir le nom et le courriel des inscrits, noter les présences et ajouter une personne venue sans inscription |
| Membre du site | Voir le contenu réservé du site. Aucun accès à l'administration |

Au démarrage, les comptes d'une version antérieure reçoivent les rôles qui gardent leurs accès : « Écriture » devient les trois gestionnaires, « Remise à la porte » devient « Remise à la porte » et « Présences ».

Chaque route d'API déclare les rôles permis dans `config.access`; le serveur refuse de démarrer si une route l'oublie.

## Espace membre

Une page, une section ou un bloc peut être réservé aux personnes connectées (champ « Visible par » de l'éditeur, puis « Publier »). Le serveur retire ce contenu avant de répondre à un visiteur anonyme ; une page réservée le renvoie à la connexion. Les membres se connectent avec le bloc Connexion ou sur `/espace-membre/connexion`. Tout compte actif, d'administration compris, voit le contenu réservé.

Un administrateur crée les membres dans « Utilisateurs », ou active l'inscription libre dans « Réglages ». Chaque compte inscrit attend l'approbation d'un administrateur. Avec l'[envoi de courriels](#envoi-de-courriels) et `PUBLIC_URL`, le visiteur confirme d'abord son adresse par un lien valable 48 heures et y choisit son mot de passe. Sans eux, il choisit son mot de passe à l'inscription et **son adresse n'est pas vérifiée** : n'approuvez que les personnes que vous reconnaissez. Pour les membres aussi, « Mot de passe oublié » demande l'envoi de courriels.

**Inviter quelqu'un.** À la création d'un utilisateur (membre ou compte d'administration), choisissez le premier accès : un mot de passe temporaire envoyé par courriel, à remplacer à la première connexion, ou un lien d'activation pour choisir le sien. Les deux sont valables 7 jours; l'invitation peut être renvoyée depuis la liste. Sans [envoi de courriels](#envoi-de-courriels), le mot de passe temporaire s'affiche une seule fois à l'administrateur, qui le transmet. Le lien demande aussi l'adresse publique du site.

Sur `/espace-membre`, chacun change son nom ; les membres y changent aussi leur mot de passe.

Limites : les images de la médiathèque restent accessibles à qui connaît leur adresse ; les articles ne peuvent pas être réservés ; un lien de menu saisi à la main vers une page réservée reste visible. L'adresse `espace-membre` est réservée : renommez avant la mise à jour une page qui la porterait.

## Boutique

Fonction Pro. Dans l'administration, sous « Boutique » :

1. **Réglages de la boutique** : modes de livraison (un ramassage ne demande aucune adresse), seuil de livraison gratuite, taxes (nom, taux, numéro d'inscription), modes de paiement hors ligne avec leurs instructions, devise, courriel avisé des commandes et, au besoin, les adresses de vos conditions de vente et de votre politique de confidentialité (la personne doit alors les accepter avant de commander). Tant qu'il manque quelque chose pour vendre, une liste de mise en route l'indique au tableau de bord et dans « Produits », avec le nombre de commandes à traiter. L'onglet « Facturation » reçoit les coordonnées et le logo de l'entreprise.
2. **Produits** : images, prix, variantes, stock, questions de personnalisation et fichiers demandés au client, et le coûtant (du produit ou de chaque variante) pour le calcul du profit. Seuls les produits « En vente » sont visibles.
3. **Codes promo** : pourcentage ou montant, période, achat minimum et nombre d'utilisations.
4. **Commandes** : statuts, numéro de suivi, fichiers joints et export CSV.
5. **Remise** : pour les billets et les ramassages sur place.
6. **Rapports de vente** : ventes, taxes, coûtant et profit sur une période, filtrés au besoin par produit, catégorie ou mode de paiement, avec aperçu à l'écran et export en PDF ou en CSV.

**Dons.** Un produit de type « Don » n'a pas de prix : la personne choisit un des montants proposés (6 au plus) ou en saisit un autre, à partir du minimum fixé. Il n'a ni variantes, ni stock, ni taxes, ni livraison ; les codes promo et le seuil de livraison gratuite ne le comptent pas. Le rapport des ventes en donne le total (« dont dons »), compté entièrement en profit. La facture d'un don **n'est pas un reçu officiel pour fins d'impôt**.

**Factures.** Une commande payée a une facture PDF : jointe au courriel qui confirme le paiement, et téléchargeable sur la page de suivi et dans la fiche de la commande. Son numéro est celui de la commande. Elle est produite à la demande avec les coordonnées actuelles de l'entreprise. Les polices intégrées couvrent les alphabets d'Europe de l'Ouest; les autres caractères s'impriment mal.

**Rapports.** Ils comptent les commandes payées, au jour du paiement; les commandes annulées et remboursées sont exclues. Le profit est le montant des articles après rabais moins leur coûtant, sans les taxes ni la livraison. Le coûtant est celui du jour de la commande; à défaut, celui de la fiche actuelle, signalé comme estimé. Les articles sans coûtant sont exclus du profit. L'aperçu à l'écran est le PDF lui-même. Un rapport filtré par produit ou catégorie ne compte que ces articles, sans taxes, livraison ni total encaissé; la catégorie est celle de la fiche actuelle.

**Remise à la porte.** Cochez « Suivre la remise » dans la fiche d'un produit ; les commandes déjà passées comptent aussi. L'écran `/admin/porte`, pensé pour le téléphone, cherche par nom, courriel ou numéro de commande et note ce qui est remis, en tout ou en partie. La page de suivi du client affiche un code QR qui ouvre sa commande (connexion requise). Une commande impayée peut être encaissée puis remise. Donnez aux bénévoles le rôle « Remise à la porte ». L'écran demande une connexion Internet.

Le catalogue est à l'adresse `/boutique` (une page publiée à cette adresse le remplace) et le bloc « Produits » l'affiche dans n'importe quelle page. Sous « Réglages de la boutique », on choisit la présentation du catalogue (cartes ou liste), le nombre de produits par page et si les visiteurs peuvent les changer. Dans un menu, la destination « Boutique » mène au catalogue; dans le bloc « Menu », « Icône du panier » affiche le nombre d'articles. Les courriels demandent l'[envoi de courriels](#envoi-de-courriels); leur lien de suivi demande `PUBLIC_URL`. Un visiteur sans compte a besoin de JavaScript pour commander.

Le panier affiche la livraison, les taxes et le total avant la commande, et refuse de dépasser le stock suivi. Les produits en vente sont trouvés par la recherche du site, figurent au plan du site avec le catalogue, et leur fiche porte des données structurées (prix et disponibilité) pour les moteurs de recherche. La liste des commandes se cherche par numéro, nom ou courriel.

### Paiements en ligne

La carte est saisie chez Stripe, PayPal ou Square, jamais sur le site. Il faut `PUBLIC_URL` en HTTPS. Les clés se saisissent dans « Réglages de la boutique » (gestionnaire de la boutique); elles ne sont plus affichées ensuite et ne sont pas exportées. Comme la configuration SMTP, elles sont dans la base et dans les copies complètes, sans chiffrement.

- **Stripe** : la clé secrète (`sk_…`, ou une clé restreinte `rk_…`), puis un webhook vers `https://votre-site/boutique/webhook/stripe` pour les événements `checkout.session.completed`, `checkout.session.async_payment_succeeded` et `checkout.session.async_payment_failed`. Copiez son secret de signature (`whsec_…`).
- **PayPal** : l'identifiant et le secret d'une application REST, puis un webhook vers `https://votre-site/boutique/webhook/paypal` pour `CHECKOUT.ORDER.APPROVED` et `PAYMENT.CAPTURE.COMPLETED`. Copiez son identifiant.
- **Square** : le jeton d'accès d'une application, puis un webhook vers `https://votre-site/boutique/webhook/square` pour l'événement `payment.updated`. Copiez sa clé de signature. La devise de l'emplacement Square doit être celle de la boutique.

Faites d'abord un achat avec les clés d'essai de Stripe et les bacs à sable de PayPal et de Square.

Le stock est réservé à la commande. Une commande Stripe, PayPal ou Square impayée après une heure est annulée et son stock rendu, après vérification chez le fournisseur. Les commandes hors ligne restent jusqu'à ce que vous les marquiez payées ou annulées. Les remboursements se font chez Stripe, PayPal, Square ou votre banque, puis se notent dans la commande.

Sans Pro, la boutique ne prend plus de commandes; les produits et les commandes restent, et un paiement déjà en cours est encore enregistré.

## Envoi de courriels

Un administrateur configure le serveur dans « Réglages » : un serveur SMTP, ou un fournisseur (Mailgun, SendGrid, Brevo, Postmark, Gmail) par son service SMTP. Le changement s'applique sans redémarrage, et « Envoyer un essai » le vérifie. `SMTP_URL` et `MAIL_FROM` dans `.env` restent utilisables ; la configuration de l'administration les remplace tant qu'elle existe.

Le mot de passe SMTP est enregistré **en clair** dans le stockage (et donc dans les copies complètes). L'administration ne le réaffiche pas, et il n'est ni dans les exports, ni dans les sauvegardes internes, ni dans « Base de données ». Les liens envoyés aux membres demandent toujours l’adresse publique du site.

**Adresse publique.** Elle se saisit dans « Réglages » → « Courriels et agenda », ou par `PUBLIC_URL` dans `.env`; celle de l’administration a priorité et s’applique sans redémarrage. Partout où ce document demande `PUBLIC_URL`, l’une ou l’autre convient.

## Assistant IA

Chaque personne ayant le rôle « Lecture » ou un rôle de gestionnaire ajoute ses configurations dans « Mon compte » : Anthropic (Claude), OpenAI, Google Gemini ou un serveur compatible OpenAI (Ollama, LM Studio, Mistral, OpenRouter…). La consommation est facturée par le fournisseur au titulaire de la clé. La fonction est gratuite.

**Partage.** Une configuration peut être partagée avec des personnes ou des niveaux choisis, avec une limite mensuelle de jetons par personne. Les invités s'en servent sans voir la clé; le propriétaire voit la consommation de chacun.

**Ce qu'il fait.** Le bouton « Assistant IA » ouvre une discussion : lire le site, créer et modifier des pages, des articles, des catégories et des thèmes, faire des rapports (fréquentation, ventes, stock, formulaires, sondages, activités, courriels, vérification, adresses introuvables). Un bouton ✨ dans les éditeurs de texte, le résumé d'article et les thèmes propose un texte ou des réglages, à accepter puis à enregistrer.

**Ce qu'il ne fait pas sans vous.** Il agit avec vos droits, par les mêmes routes que l'administration. Ce qu'il crée reste en brouillon. Publier, activer un thème, créer une catégorie ou modifier un contenu en ligne ou qu'il n'a pas créé demande votre confirmation. Il ne supprime rien.

**Données envoyées au fournisseur.** Vos demandes, et le contenu du site que l'assistant lit pour y répondre, brouillons compris. Les rapports ne transmettent que des totaux : ni noms, ni courriels, ni adresses, ni texte des réponses. Ce que vous écrivez vous-même dans la discussion est transmis tel quel.

**Clés.** Elles sont chiffrées avec `AI_SECRET_KEY`, sinon avec le fichier `ai.key` du dossier des données (`DATA_DIR`, volume `data` avec Docker). Les sauvegardes et la migration copient les clés chiffrées, pas ce secret : après une restauration sur une autre machine, ressaisissez-les ou recopiez le secret. En mode fichiers ou SQLite, copier tout le dossier `data/` emporte aussi `ai.key`. Les configurations et les conversations ne sont pas dans l'export JSON.

**Serveur local.** Une adresse du réseau local n'est appelée que si elle figure dans `AI_ALLOW_PRIVATE_HOSTS`, par exemple `localhost:11434` pour Ollama. Tout utilisateur de l'assistant peut alors l'indiquer.

## Comptes et connexion

Chaque utilisateur peut activer la double authentification dans « Mon compte » : une application d'authentification (TOTP) donne alors un code à chaque connexion, et huit codes de secours à usage unique sont affichés à l'activation. Un administrateur peut la retirer à un autre utilisateur dans « Utilisateurs ».

**Mot de passe oublié.** Avec l'[envoi de courriels](#envoi-de-courriels) et `PUBLIC_URL`, l'écran de connexion de l'administration, la page « Mot de passe oublié » du site, le bloc Connexion et l'icône de compte mènent à un lien envoyé par courriel. Pour un compte d'administration, il est valable une heure, à usage unique, qui ferme les sessions ouvertes. La double authentification reste exigée. Qui contrôle la boîte courriel d'un administrateur sans double authentification peut donc prendre son compte : activez-la.

Sans envoi de courriels, ou si le téléphone est perdu, et sans autre administrateur : sur le serveur, lancez

```bash
npm run reset-password -- --email adresse@exemple.com            # nouveau mot de passe
npm run reset-password -- --email adresse@exemple.com --disable-2fa
```

La commande affiche le nouveau mot de passe et ferme les sessions du compte. En mode fichiers, arrêtez d'abord le CMS. Le secret de la double authentification est enregistré en clair dans le stockage.

## Sauvegardes et données sensibles

### Copie complète automatique

Indiquez `BACKUP_DIR` dans `.env` : le CMS y copie alors tout le site, images, comptes et réponses aux formulaires compris, toutes les `BACKUP_EVERY_HOURS` heures (24), et garde les `BACKUP_KEEP` copies les plus récentes (7). Chaque copie est un dossier de données, dans les deux modes de stockage. La date de la dernière est affichée dans « Import et export ».

```bash
npm run backup                                  # une copie maintenant
npm run restore -- <dossier de la copie> --force  # remplace tout le contenu actuel
```

Arrêtez le CMS avant de restaurer ; en mode fichiers, aussi avant `npm run backup`. Sans `--force`, la restauration n'écrit que dans un stockage vide.

Limites : ce n'est pas un instantané (un contenu modifié pendant la copie peut y être légèrement décalé) ; la copie n'est pas chiffrée et contient les secrets ; placez-la sur un autre disque.

Si la copie automatique échoue, ou ne se fait plus depuis deux intervalles, un bandeau l'indique aux administrateurs dans l'administration. Avec l'[envoi de courriels](#envoi-de-courriels), ils reçoivent aussi un message, un seul par panne. Sans `BACKUP_DIR`, le bandeau rappelle qu'aucune copie n'est configurée; on peut le masquer. Un CMS arrêté n'envoie rien.

### Exports et sauvegardes internes

- L'export JSON et les sauvegardes internes ne contiennent ni les comptes ni les réponses aux formulaires. Les sauvegardes internes ne contiennent pas non plus les images. Pour une copie complète, utilisez la copie automatique ci-dessus.
- Les jetons d'API sont enregistrés en clair dans le stockage. L'administration ne les réaffiche pas et les exports les omettent, mais protégez l'accès à la base ou au dossier.
- Les sources d'API ne peuvent pas appeler le réseau local, sauf les serveurs nommés dans `API_ALLOW_PRIVATE_HOSTS`.
- Les réponses aux formulaires se consultent dans l'administration. Pour être averti par courriel, configurez l'[envoi de courriels](#envoi-de-courriels), puis indiquez une adresse dans chaque formulaire. La réponse reste enregistrée si l'envoi échoue (l'échec est noté dans le journal). L'adresse figure dans les exports de formulaires.
