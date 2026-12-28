#!/usr/bin/env bash
# Installation d'OlogicWeb sous Linux, en natif ou avec Docker. Aide : ./install.sh --help
# Relançable : sert aussi à reconstruire après un « git pull ». Aucune donnée n'est supprimée.
set -euo pipefail

APP_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ENV_FILE="$APP_DIR/.env"
UNIT=/etc/systemd/system/ologicweb.service
NODE_MIN_MAJOR=24
NODE_MIN_MINOR=7

MODE='' STORAGE='' MONGO_URI='' PORT_OPT='' SERVICE='' YES=0

usage() {
  cat <<'EOF'
Utilisation : ./install.sh [options]

  --mode native|docker     type d'installation
  --storage files|sqlite|uri|container
                           données : dossiers de l'application, base SQLite, serveur MongoDB
                           existant, ou MongoDB dans un conteneur (Docker seulement)
  --mongodb-uri ADRESSE    serveur MongoDB existant (implique --storage uri)
  --port N                 port du site (3000 par défaut)
  --service, --no-service  natif : démarrer avec la machine (systemd) ou non
  -y, --yes                aucune question : valeurs par défaut, installations acceptées
  -h, --help               cette aide

Sans option, le script pose les questions.
EOF
}

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '\033[33mAttention : %s\033[0m\n' "$*" >&2; }
die() { printf '\033[31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

while [ $# -gt 0 ]; do
  case $1 in
    --mode | --storage | --mongodb-uri | --port)
      [ $# -ge 2 ] || die "Valeur manquante après $1"
      case $1 in
        --mode) MODE=$2 ;;
        --storage) STORAGE=$2 ;;
        --mongodb-uri) MONGO_URI=$2 STORAGE=uri ;;
        --port) PORT_OPT=$2 ;;
      esac
      shift 2
      ;;
    --service) SERVICE=yes; shift ;;
    --no-service) SERVICE=no; shift ;;
    -y | --yes) YES=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
done
case $MODE in '' | native | docker) ;; *) die "--mode : native ou docker" ;; esac
case $STORAGE in '' | files | sqlite | uri | container) ;; *) die "--storage : files, sqlite, uri ou container" ;; esac

# --- Questions ---------------------------------------------------------------

# ask VARIABLE "question" "valeur par défaut"
ask() {
  local reply=''
  if [ "$YES" = 0 ]; then
    [ -t 0 ] || die "Pas de terminal pour répondre aux questions : ajoutez -y et les options voulues."
    read -r -p "$2${3:+ [$3]} : " reply
  fi
  printf -v "$1" '%s' "${reply:-$3}"
}

# confirm "question" : oui par défaut.
confirm() {
  local r
  ask r "$1 (o/n)" o
  case $r in [oOyY]*) return 0 ;; *) return 1 ;; esac
}

# --- Outils système ----------------------------------------------------------

as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  else
    has sudo || die "Droits root requis et sudo est absent : relancez le script en root."
    sudo "$@"
  fi
}

pkg_install() {
  if has apt-get; then as_root apt-get update -qq && as_root apt-get install -y "$@"
  elif has dnf; then as_root dnf install -y "$@"
  elif has yum; then as_root yum install -y "$@"
  elif has zypper; then as_root zypper --non-interactive install "$@"
  elif has pacman; then as_root pacman -S --needed --noconfirm "$@"
  elif has apk; then as_root apk add "$@"
  else die "Gestionnaire de paquets inconnu : installez $* puis relancez."
  fi
}

# need_tool commande paquet
need_tool() {
  has "$1" && return 0
  confirm "$1 est absent. L'installer ?" || die "$1 est requis."
  pkg_install "$2"
}

# --- Fichier .env ------------------------------------------------------------

env_get() {
  [ -f "$ENV_FILE" ] || return 0
  local v
  v=$(sed -n "s/^[[:space:]]*$1=//p" "$ENV_FILE" | tail -n 1 | tr -d '\r')
  case $v in
    \'*\') v=${v#\'} v=${v%\'} ;;
    \"*\") v=${v#\"} v=${v%\"} ;;
  esac
  printf '%s' "$v"
}

# env_set CLÉ valeur : remplace la ligne active, ou l'ajoute. Les autres lignes sont gardées.
env_set() {
  local tmp line done=0
  tmp=$(mktemp)
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ $line =~ ^[[:space:]]*$1= ]]; then
      [ "$done" = 1 ] || printf '%s=%s\n' "$1" "$2"
      done=1
    else
      printf '%s\n' "$line"
    fi
  done <"$ENV_FILE" >"$tmp"
  [ "$done" = 1 ] || printf '%s=%s\n' "$1" "$2" >>"$tmp"
  # Écriture dans le fichier existant : propriétaire et droits conservés.
  cat "$tmp" >"$ENV_FILE"
  rm -f "$tmp"
}

# Chemin absolu d'un dossier indiqué dans .env (relatif : à partir du projet).
abs_path() { case $1 in /*) printf '%s' "$1" ;; *) printf '%s/%s' "$APP_DIR" "${1#./}" ;; esac; }

configure() {
  say "Configuration"
  if [ ! -f "$ENV_FILE" ]; then
    (umask 077 && cp "$APP_DIR/.env.example" "$ENV_FILE")
    # Créé par sudo : le rendre au propriétaire du projet.
    [ "$(id -u)" != 0 ] || chown "$(stat -c %u:%g "$APP_DIR")" "$ENV_FILE"
    info ".env créé à partir de .env.example"
  elif [ -z "$STORAGE" ]; then
    local current="les dossiers de l'application"
    [ -z "$(env_get SQLITE_PATH)" ] || current="SQLite"
    [ -z "$(env_get MONGODB_URI)" ] || current="MongoDB"
    if confirm ".env existe (données : $current). Garder ce stockage ?"; then STORAGE=keep; fi
  fi
  chmod o-rwx "$ENV_FILE" 2>/dev/null || warn "Droits de .env inchangés (il appartient à un autre compte)."

  if [ -z "$STORAGE" ]; then
    echo "Où enregistrer les données ?"
    echo "  1) Dans les dossiers de l'application (rien à installer)"
    echo "  2) Dans une base SQLite, un seul fichier (rien à installer)"
    echo "  3) Sur un serveur MongoDB existant"
    [ "$MODE" != docker ] || echo "  4) Dans un conteneur MongoDB"
    local choice
    ask choice "Choix" 1
    case $choice in
      1) STORAGE=files ;;
      2) STORAGE=sqlite ;;
      3) STORAGE=uri ;;
      4) STORAGE=container ;;
      *) die "Choix invalide : $choice" ;;
    esac
  fi
  [ "$STORAGE" != container ] || [ "$MODE" = docker ] || die "Le conteneur MongoDB demande --mode docker."

  local before before_sqlite
  before=$(env_get MONGODB_URI)
  before_sqlite=$(env_get SQLITE_PATH)
  case $STORAGE in
    files)
      env_set MONGODB_URI ''
      env_set SQLITE_PATH ''
      env_set COMPOSE_PROFILES ''
      ;;
    sqlite)
      env_set MONGODB_URI ''
      env_set SQLITE_PATH "${before_sqlite:-data/ologicweb.db}"
      env_set COMPOSE_PROFILES ''
      ;;
    uri)
      [ -n "$MONGO_URI" ] || ask MONGO_URI "Adresse (mongodb://utilisateur:motdepasse@hote:27017/ologicweb?authSource=admin)" "$before"
      [[ $MONGO_URI =~ ^mongodb(\+srv)?:// ]] || die "L'adresse doit commencer par mongodb:// ou mongodb+srv://"
      [[ $MONGO_URI != *\'* ]] || die "Encodez l'apostrophe de l'adresse : %27"
      env_set MONGODB_URI "'$MONGO_URI'"
      env_set SQLITE_PATH ''
      env_set COMPOSE_PROFILES ''
      ;;
    container)
      configure_mongo_container
      env_set SQLITE_PATH ''
      ;;
  esac
  if [ "$STORAGE" != keep ] && [ -d "$APP_DIR/data" ] &&
    { [ "$before" != "$(env_get MONGODB_URI)" ] || [ "$before_sqlite" != "$(env_get SQLITE_PATH)" ]; }; then
    warn "le stockage change; le contenu existant n'est pas copié (voir « Passer d'un mode à l'autre » dans README.md)."
  fi

  local uri
  uri=$(env_get MONGODB_URI)
  if [ "$MODE" = native ] && [[ $uri == *@mongo:* ]]; then
    die "MONGODB_URI vise le conteneur MongoDB, inaccessible en natif. Relancez avec --storage files ou --storage uri."
  fi
  if [ "$MODE" = docker ] && [[ $uri =~ (@|//)(localhost|127\.0\.0\.1)([:/]|$) ]]; then
    warn "dans un conteneur, « localhost » n'est pas cette machine : utilisez host.docker.internal dans MONGODB_URI."
  fi

  local port=$PORT_OPT current_port
  current_port=$(env_get PORT)
  [ -n "$port" ] || ask port "Port du site" "${current_port:-3000}"
  if ! [[ $port =~ ^[0-9]{1,5}$ ]] || ((10#$port < 1 || 10#$port > 65535)); then die "Port invalide : $port"; fi
  env_set PORT "$port"
  PORT_VALUE=$port
}

configure_mongo_container() {
  local password
  password=$(env_get MONGO_PASSWORD)
  # Le mot de passe n'est pris en compte qu'à la création de la base : on garde celui qui existe.
  [ -n "$password" ] || password=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  env_set MONGO_PASSWORD "$password"
  env_set COMPOSE_PROFILES mongo
  env_set MONGODB_URI "'mongodb://ologicweb:$password@mongo:27017/ologicweb?authSource=admin'"
  if [ -z "$(env_get MONGO_IMAGE)" ] && [ "$(uname -m)" = x86_64 ] && ! grep -qw avx /proc/cpuinfo; then
    warn "ce processeur n'a pas AVX, exigé par MongoDB 5 et plus : MongoDB 4.4 sera utilisé (plus maintenu)."
    env_set MONGO_IMAGE mongo:4.4
  fi
}

# --- Installation native -----------------------------------------------------

node_ok() {
  has node && has npm || return 1
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>$NODE_MIN_MAJOR||(a===$NODE_MIN_MAJOR&&b>=$NODE_MIN_MINOR)?0:1)"
}

install_node() {
  local arch base tmp sums file
  if [ -f /etc/alpine-release ]; then die "Pas de Node.js officiel pour Alpine : utilisez --mode docker."; fi
  case $(uname -m) in
    x86_64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) die "Processeur $(uname -m) non pris en charge : utilisez --mode docker ou installez Node.js $NODE_MIN_MAJOR.$NODE_MIN_MINOR ou plus." ;;
  esac
  need_tool curl curl
  need_tool tar tar
  if ! has xz; then
    if has apt-get; then need_tool xz xz-utils; else need_tool xz xz; fi
  fi

  say "Installation de Node.js $NODE_MIN_MAJOR (nodejs.org) dans /usr/local/lib/nodejs"
  base="https://nodejs.org/dist/latest-v$NODE_MIN_MAJOR.x"
  tmp=$(mktemp -d)
  sums=$(curl -fsSL "$base/SHASUMS256.txt")
  file=$(printf '%s\n' "$sums" | awk -v s="linux-$arch.tar.xz" 'index($2, s) { print $2 }')
  [ -n "$file" ] || die "Archive Node.js introuvable pour linux-$arch."
  curl -fL --progress-bar -o "$tmp/$file" "$base/$file"
  (cd "$tmp" && printf '%s\n' "$sums" | grep " $file\$" | sha256sum -c -) || die "Somme de contrôle incorrecte : archive rejetée."
  as_root mkdir -p /usr/local/lib/nodejs /usr/local/bin
  as_root tar -xJf "$tmp/$file" -C /usr/local/lib/nodejs --no-same-owner
  local bin="/usr/local/lib/nodejs/${file%.tar.xz}/bin" name
  for name in node npm npx; do as_root ln -sfn "$bin/$name" "/usr/local/bin/$name"; done
  rm -rf "$tmp"
  export PATH="/usr/local/bin:$PATH"
  hash -r
}

# Compile sous le compte propriétaire du projet, pour ne pas laisser de fichiers root (sudo ./install.sh).
build_app() {
  local owner run=()
  owner=$(stat -c %U "$APP_DIR")
  if [ "$(id -u)" = 0 ] && [ "$owner" != root ] && [ "$owner" != UNKNOWN ] && has runuser; then
    run=(runuser -u "$owner" -- env "HOME=$(getent passwd "$owner" | cut -d: -f6)" "PATH=$PATH")
  fi
  say "Installation des dépendances et compilation"
  # Les variables mettent de côté le téléchargement de MongoDB pour les tests, et gardent les outils de compilation.
  (cd "$APP_DIR" && "${run[@]+"${run[@]}"}" env MONGOMS_DISABLE_POSTINSTALL=1 NODE_ENV=development npm ci --no-audit --no-fund)
  (cd "$APP_DIR" && "${run[@]+"${run[@]}"}" env -u NODE_ENV npm run build)
}

has_systemd() { has systemctl && [ -d /run/systemd/system ]; }

install_service() {
  local user node_bin data backup sqlite sqlite_dir='' home_mode=true path
  node_bin=$(command -v node)
  user=$(stat -c %U "$APP_DIR")
  if [ "$user" = root ] || [ "$user" = UNKNOWN ]; then
    user=ologicweb
    if ! id "$user" >/dev/null 2>&1; then
      say "Création du compte système « $user »"
      as_root useradd --system --user-group --no-create-home --shell "$(command -v nologin || echo /bin/false)" "$user"
    fi
  fi
  data=$(env_get DATA_DIR)
  data=$(abs_path "${data:-data}")
  backup=$(env_get BACKUP_DIR)
  [ -z "$backup" ] || backup=$(abs_path "$backup")

  # SQLite écrit aussi des fichiers à côté de la base : son dossier doit être modifiable.
  sqlite=$(env_get SQLITE_PATH)
  if [ -n "$sqlite" ]; then
    sqlite=$(abs_path "$sqlite")
    sqlite_dir=${sqlite%/*}
    [[ $sqlite_dir/ != "$data"/* ]] || sqlite_dir=''
    [ "$sqlite_dir" != "$APP_DIR" ] || die "SQLITE_PATH doit être dans un dossier à part, par exemple data/ologicweb.db."
  fi

  for path in "$APP_DIR" "$data" "$backup" "$sqlite_dir" "$node_bin"; do
    case $path in /home/* | /root/*) home_mode=read-only ;; esac
  done

  # Le service lit .env et écrit dans les dossiers de données.
  as_root chgrp "$(id -gn "$user")" "$ENV_FILE"
  as_root chmod 640 "$ENV_FILE"
  if [ -z "$(env_get MONGODB_URI)" ]; then
    as_root mkdir -p "$data"
    as_root chown -R "$user:" "$data"
    as_root chmod 700 "$data"
  fi
  if [ -n "$backup" ]; then
    as_root mkdir -p "$backup"
    as_root chown "$user:" "$backup"
  fi
  if [ -n "$sqlite_dir" ]; then
    as_root mkdir -p "$sqlite_dir"
    as_root chown "$user:" "$sqlite_dir"
  fi
  # Base créée auparavant par un autre compte (démarrage à la main, migration).
  for path in "$sqlite" "$sqlite-wal" "$sqlite-shm"; do
    [ -z "$sqlite" ] || [ ! -f "$path" ] || as_root chown "$user:" "$path"
  done

  as_root runuser -u "$user" -- test -r "$APP_DIR/apps/server/dist/server.js" &&
    as_root runuser -u "$user" -- test -r "$ENV_FILE" &&
    as_root runuser -u "$user" -- "$node_bin" -e 0 ||
    die "Le compte « $user » ne peut pas lire $APP_DIR ou exécuter $node_bin. Placez le projet dans un dossier accessible (ex. /opt/OlogicWeb), puis relancez."

  say "Service systemd « ologicweb » (compte $user)"
  local unit
  unit=$(mktemp)
  local line
  while IFS= read -r line; do
    case $line in
      '# '*) continue ;;
      User=*) line="User=$user" ;;
      WorkingDirectory=*) line="WorkingDirectory=$APP_DIR" ;;
      ExecStart=*) line="ExecStart=\"$node_bin\" --env-file=.env apps/server/dist/server.js" ;;
      ReadWritePaths=*) line="ReadWritePaths=\"-$data\"${sqlite_dir:+ \"$sqlite_dir\"}" ;;
      '#ReadWritePaths='*) [ -z "$backup" ] || line="ReadWritePaths=\"$backup\"" ;;
      ProtectHome=*) line="ProtectHome=$home_mode" ;;
    esac
    printf '%s\n' "$line"
  done <"$APP_DIR/deploy/ologicweb.service" >"$unit"
  as_root install -m 644 "$unit" "$UNIT"
  rm -f "$unit"
  SERVICE_USER=$user
  as_root systemctl daemon-reload
  as_root systemctl enable ologicweb >/dev/null
  as_root systemctl restart ologicweb
}

install_native() {
  if ! node_ok; then
    confirm "Node.js $NODE_MIN_MAJOR.$NODE_MIN_MINOR ou plus est requis$(has node && echo " (trouvé : $(node -v))"). L'installer ?" || die "Node.js est requis."
    install_node
    node_ok || die "Node.js reste introuvable ou trop ancien (trouvé : $(command -v node || echo aucun)). Vérifiez le PATH."
  fi
  info "Node.js $(node -v), npm $(npm -v)"

  if [ -z "$SERVICE" ]; then
    if has_systemd; then
      if confirm "Démarrer OlogicWeb avec la machine (service systemd) ?"; then SERVICE=yes; else SERVICE=no; fi
    else
      SERVICE=no
    fi
  elif [ "$SERVICE" = yes ] && ! has_systemd; then
    warn "systemd est absent : aucun service ne sera créé."
    SERVICE=no
  fi
  # Un service ne peut pas compter sur un Node installé dans un dossier personnel (nvm, etc.).
  if [ "$SERVICE" = yes ] && [[ $(command -v node) == /home/* || $(command -v node) == /root/* ]]; then
    confirm "Node.js est dans un dossier personnel. Installer une copie système pour le service ?" || die "Relancez avec --no-service."
    install_node
  fi

  configure

  # La compilation remplace les fichiers utilisés par le service.
  if has_systemd && systemctl is-active --quiet ologicweb; then
    say "Arrêt du service le temps de la compilation"
    as_root systemctl stop ologicweb
    [ "$SERVICE" = yes ] || warn "le service reste arrêté : « systemctl start ologicweb » après l'installation."
  fi
  build_app

  SERVICE_USER=''
  if [ "$SERVICE" = yes ]; then
    install_service
    local i
    for ((i = 0; i < 30; i++)); do
      if node -e "fetch('http://127.0.0.1:$PORT_VALUE/api/setup').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then break; fi
      sleep 1
    done
    as_root systemctl is-active --quiet ologicweb && [ "$i" -lt 30 ] ||
      die "Le service ne répond pas. Journal : journalctl -u ologicweb -n 50"
    say "OlogicWeb est installé et démarré"
    show_address "$(as_root journalctl -u ologicweb --no-pager -n 30 -o cat)"
    info "Journal : journalctl -u ologicweb -f"
    [ -n "$(env_get MONGODB_URI)" ] ||
      info "Commandes (service arrêté) : sudo -u $SERVICE_USER $(command -v node) --env-file=.env apps/server/dist/reset-password.js --email …"
  else
    say "OlogicWeb est installé"
    info "Démarrage : cd \"$APP_DIR\" && npm start"
    info "La console affichera l'adresse /admin/setup et le jeton d'installation."
  fi
}

# --- Installation avec Docker ------------------------------------------------

DOCKER=()

docker_ready() {
  if docker info >/dev/null 2>&1; then DOCKER=(docker)
  elif [ "$(id -u)" != 0 ] && has sudo && sudo docker info >/dev/null 2>&1; then DOCKER=(sudo docker)
  else return 1
  fi
}

install_docker() {
  say "Installation de Docker"
  if has apk; then
    as_root apk add docker docker-cli-compose
    as_root rc-update add docker default || true
  else
    need_tool curl curl
    local tmp
    tmp=$(mktemp)
    curl -fsSL https://get.docker.com -o "$tmp"
    as_root sh "$tmp" || die "Le script get.docker.com a échoué : installez Docker pour votre distribution, puis relancez."
    rm -f "$tmp"
  fi
}

install_compose() {
  if has apk; then as_root apk add docker-cli-compose; return; fi
  local p
  # Le nom du paquet dépend de la provenance de Docker (dépôt officiel, Ubuntu, Debian).
  for p in docker-compose-plugin docker-compose-v2 docker-compose; do
    pkg_install "$p" && "${DOCKER[@]}" compose version >/dev/null 2>&1 && return 0
  done
  return 1
}

compose() { "${DOCKER[@]}" compose --project-directory "$APP_DIR" "$@"; }

install_with_docker() {
  if ! has docker; then
    confirm "Docker est absent. L'installer ?" || die "Docker est requis."
    install_docker
    hash -r
  fi
  if ! docker_ready; then
    if has_systemd; then as_root systemctl enable --now docker
    elif has rc-service; then as_root rc-service docker start && sleep 5
    fi
    docker_ready || die "Le service Docker ne répond pas. Démarrez-le, puis relancez."
  fi
  if ! "${DOCKER[@]}" compose version >/dev/null 2>&1; then
    confirm "Docker Compose v2 est absent. L'installer ?" || die "Docker Compose v2 est requis."
    install_compose || die "Impossible d'installer Docker Compose v2 : voir https://docs.docker.com/compose/install/"
  fi
  info "$("${DOCKER[@]}" --version)"

  if has_systemd && systemctl is-active --quiet ologicweb; then
    confirm "Le service natif « ologicweb » est actif et occupe sans doute le port. L'arrêter et le désactiver ?" &&
      as_root systemctl disable --now ologicweb
  fi

  configure
  if [ -n "$(env_get SQLITE_PATH)" ] && [ "$(env_get SQLITE_PATH)" != data/ologicweb.db ]; then
    warn "avec Docker, la base SQLite est toujours data/ologicweb.db dans le volume : SQLITE_PATH sert seulement à choisir ce mode."
  fi
  if [ -z "$(env_get MONGODB_URI)" ] && [ -d "$APP_DIR/data" ]; then
    warn "le dossier data/ de cette machine n'est pas repris : le conteneur utilise son propre volume (voir README.md)."
  fi

  local backup
  backup=$(env_get BACKUP_DIR)
  if [ -n "$backup" ]; then
    [[ $backup == /* ]] || die "Avec Docker, BACKUP_DIR doit être un chemin absolu."
    if [ ! -d "$backup" ]; then
      as_root mkdir -p "$backup"
      as_root chown 1000:1000 "$backup"
    else
      [ "$(stat -c %u "$backup")" = 1000 ] || warn "le conteneur écrit avec l'identifiant 1000 : donnez-lui $backup (chown 1000:1000)."
    fi
  fi

  say "Construction de l'image et démarrage"
  compose up -d --build

  local i
  for ((i = 0; i < 60; i++)); do
    compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/setup').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1 && break
    sleep 2
  done
  [ "$i" -lt 60 ] || die "Le conteneur ne répond pas. Journal : ${DOCKER[*]} compose logs app"

  say "OlogicWeb est installé et démarré"
  show_address "$(compose logs --no-color --no-log-prefix --tail 30 app)"
  info "Journal : ${DOCKER[*]} compose logs -f app"
  info "Arrêt   : ${DOCKER[*]} compose down   (les données restent dans les volumes)"
}

# --- Fin ---------------------------------------------------------------------

show_address() {
  local url token
  url=$(env_get PUBLIC_URL)
  info "Adresse : ${url:-http://localhost:$PORT_VALUE}"
  token=$(printf '%s\n' "$1" | sed -n "s/.*Jeton d'installation : *//p" | tail -n 1)
  if [ -n "$token" ]; then
    info "Première installation : ${url:-http://localhost:$PORT_VALUE}/admin/setup"
    info "Jeton d'installation  : $token"
  else
    info "Administration : ${url:-http://localhost:$PORT_VALUE}/admin/"
  fi
}

main() {
  [ "$(uname -s)" = Linux ] || die "Ce script est prévu pour Linux. Sous Windows : install.ps1."
  [ -f "$APP_DIR/package.json" ] && [ -f "$APP_DIR/.env.example" ] || die "Lancez ce script depuis le dossier d'OlogicWeb."
  if [ -z "$MODE" ]; then
    echo "Comment installer OlogicWeb ?"
    echo "  1) En natif (Node.js sur cette machine)"
    echo "  2) Avec Docker"
    local choice
    ask choice "Choix" 1
    case $choice in
      1) MODE=native ;;
      2) MODE=docker ;;
      *) die "Choix invalide : $choice" ;;
    esac
  fi
  if [ "$MODE" = native ]; then install_native; else install_with_docker; fi
}

main
