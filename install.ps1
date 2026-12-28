<#
.SYNOPSIS
  Installe OlogicWeb sous Windows, en natif ou avec Docker.
.DESCRIPTION
  Sans paramètre, le script pose les questions. Relançable : sert aussi à reconstruire
  après un « git pull ». Aucune donnée n'est supprimée.
  Lancement : powershell -ExecutionPolicy Bypass -File .\install.ps1
.PARAMETER Mode
  native ou docker.
.PARAMETER Storage
  files (dossiers de l'application), sqlite (base SQLite), uri (serveur MongoDB existant) ou container (MongoDB dans Docker).
.PARAMETER MongoUri
  Adresse d'un serveur MongoDB existant (implique -Storage uri).
.PARAMETER Port
  Port du site (3000 par défaut).
.PARAMETER Service
  Natif : démarrer avec Windows (tâche planifiée). Demande les droits administrateur.
.PARAMETER NoService
  Natif : ne pas démarrer avec Windows.
.PARAMETER Yes
  Aucune question : valeurs par défaut, installations acceptées.
#>
[CmdletBinding()]
param(
  [ValidateSet('native', 'docker')][string]$Mode,
  [ValidateSet('files', 'sqlite', 'uri', 'container')][string]$Storage,
  [string]$MongoUri,
  [ValidateRange(1, 65535)][int]$Port,
  [switch]$Service,
  [switch]$NoService,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$AppDir = $PSScriptRoot
$EnvFile = Join-Path $AppDir '.env'
$TaskName = 'OlogicWeb'
$NodeMin = [version]'24.7'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
if ($MongoUri) { $Storage = 'uri' }

function Say($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Info($text) { Write-Host "    $text" }
function Warn($text) { Write-Host "Attention : $text" -ForegroundColor Yellow }
function Has($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Ask($question, $default) {
  if ($Yes) { return "$default" }
  $suffix = ''
  if ("$default") { $suffix = " [$default]" }
  $reply = Read-Host "$question$suffix"
  if ($reply) { return $reply }
  return "$default"
}

# Oui par défaut.
function Confirm-Step($question) { (Ask "$question (o/n)" 'o') -match '^[oOyY]' }

# Exécute un programme et arrête le script s'il échoue.
function Invoke-Checked([string]$program, [string[]]$arguments) {
  & $program @arguments
  if ($LASTEXITCODE -ne 0) { throw "Échec de la commande : $program $($arguments -join ' ')" }
}

# Vrai si le programme réussit; sa sortie est ignorée.
function Test-Command([string]$program, [string[]]$arguments) {
  # Windows PowerShell 5.1 traite la sortie d'erreur redirigée comme une erreur du script.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $program @arguments *> $null; return ($LASTEXITCODE -eq 0) }
  catch { return $false }
  finally { $ErrorActionPreference = $previous }
}

function Test-Admin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Reprend le PATH enregistré après une installation.
function Update-Path {
  $env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'
}

# --- Fichier .env -------------------------------------------------------------

function Get-EnvValue($key) {
  if (-not (Test-Path $EnvFile)) { return '' }
  $value = ''
  foreach ($line in [IO.File]::ReadAllLines($EnvFile, $Utf8)) {
    if ($line -match "^\s*$key=(.*)$") { $value = $Matches[1].Trim() }
  }
  if ($value -match "^'(.*)'$" -or $value -match '^"(.*)"$') { $value = $Matches[1] }
  return $value
}

# Remplace la ligne active, ou l'ajoute. Les autres lignes sont gardées. UTF-8 sans BOM, exigé par Node.
function Set-EnvValue($key, $value) {
  $done = $false
  $lines = @(foreach ($line in [IO.File]::ReadAllLines($EnvFile, $Utf8)) {
      if ($line -match "^\s*$key=") {
        if (-not $done) { "$key=$value" }
        $done = $true
      } else { $line }
    })
  if (-not $done) { $lines += "$key=$value" }
  [IO.File]::WriteAllLines($EnvFile, [string[]]$lines, $Utf8)
}

function Resolve-AppPath($path) {
  if ([IO.Path]::IsPathRooted($path)) { return $path }
  return (Join-Path $AppDir $path)
}

# .env contient des mots de passe : compte courant, administrateurs et système seulement.
function Protect-EnvFile {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if (-not (Test-Command 'icacls.exe' @($EnvFile, '/inheritance:r', '/grant:r', "*${me}:F", '*S-1-5-32-544:F', '*S-1-5-18:F'))) {
    Warn "les droits d'accès de .env n'ont pas pu être restreints."
  }
}

function Set-Configuration {
  Say 'Configuration'
  $choice = $Storage
  if (-not (Test-Path $EnvFile)) {
    Copy-Item (Join-Path $AppDir '.env.example') $EnvFile
    Info '.env créé à partir de .env.example'
  } elseif (-not $choice) {
    $current = "les dossiers de l'application"
    if (Get-EnvValue 'SQLITE_PATH') { $current = 'SQLite' }
    if (Get-EnvValue 'MONGODB_URI') { $current = 'MongoDB' }
    if (Confirm-Step ".env existe (données : $current). Garder ce stockage ?") { $choice = 'keep' }
  }
  Protect-EnvFile

  if (-not $choice) {
    Write-Host 'Où enregistrer les données ?'
    Write-Host "  1) Dans les dossiers de l'application (rien à installer)"
    Write-Host '  2) Dans une base SQLite, un seul fichier (rien à installer)'
    Write-Host '  3) Sur un serveur MongoDB existant'
    if ($Mode -eq 'docker') { Write-Host '  4) Dans un conteneur MongoDB' }
    switch (Ask 'Choix' '1') {
      '1' { $choice = 'files' }
      '2' { $choice = 'sqlite' }
      '3' { $choice = 'uri' }
      '4' { $choice = 'container' }
      default { throw 'Choix invalide.' }
    }
  }
  if ($choice -eq 'container' -and $Mode -ne 'docker') { throw 'Le conteneur MongoDB demande -Mode docker.' }

  $before = Get-EnvValue 'MONGODB_URI'
  $beforeSqlite = Get-EnvValue 'SQLITE_PATH'
  if ($choice -eq 'files') {
    Set-EnvValue 'MONGODB_URI' ''
    Set-EnvValue 'SQLITE_PATH' ''
    Set-EnvValue 'COMPOSE_PROFILES' ''
  } elseif ($choice -eq 'sqlite') {
    $path = $beforeSqlite
    if (-not $path) { $path = 'data/ologicweb.db' }
    Set-EnvValue 'MONGODB_URI' ''
    Set-EnvValue 'SQLITE_PATH' $path
    Set-EnvValue 'COMPOSE_PROFILES' ''
  } elseif ($choice -eq 'uri') {
    $uri = $MongoUri
    if (-not $uri) { $uri = Ask 'Adresse (mongodb://utilisateur:motdepasse@hote:27017/ologicweb?authSource=admin)' $before }
    if ($uri -notmatch '^mongodb(\+srv)?://') { throw "L'adresse doit commencer par mongodb:// ou mongodb+srv://" }
    if ($uri.Contains("'")) { throw "Encodez l'apostrophe de l'adresse : %27" }
    Set-EnvValue 'MONGODB_URI' "'$uri'"
    Set-EnvValue 'SQLITE_PATH' ''
    Set-EnvValue 'COMPOSE_PROFILES' ''
  } elseif ($choice -eq 'container') {
    Set-MongoContainer
    Set-EnvValue 'SQLITE_PATH' ''
  }
  if ($choice -ne 'keep' -and ($before -ne (Get-EnvValue 'MONGODB_URI') -or $beforeSqlite -ne (Get-EnvValue 'SQLITE_PATH')) -and (Test-Path (Join-Path $AppDir 'data'))) {
    Warn "le stockage change; le contenu existant n'est pas copié (voir « Passer d'un mode à l'autre » dans README.md)."
  }

  $uri = Get-EnvValue 'MONGODB_URI'
  if ($Mode -eq 'native' -and $uri -match '@mongo:') {
    throw 'MONGODB_URI vise le conteneur MongoDB, inaccessible en natif. Relancez avec -Storage files ou -Storage uri.'
  }
  if ($Mode -eq 'docker' -and $uri -match '(@|//)(localhost|127\.0\.0\.1)([:/]|$)') {
    Warn "dans un conteneur, « localhost » n'est pas cette machine : utilisez host.docker.internal dans MONGODB_URI."
  }

  $sitePort = "$Port"
  if (-not $Port) {
    $current = Get-EnvValue 'PORT'
    if (-not $current) { $current = '3000' }
    $sitePort = Ask 'Port du site' $current
  }
  $number = 0
  if (-not [int]::TryParse($sitePort, [ref]$number) -or $number -lt 1 -or $number -gt 65535) { throw "Port invalide : $sitePort" }
  Set-EnvValue 'PORT' $number
  $script:SitePort = $number
}

function Test-Avx {
  $signature = '[DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint feature);'
  $kernel = Add-Type -MemberDefinition $signature -Name Processor -Namespace OlogicWeb -PassThru
  return $kernel::IsProcessorFeaturePresent(39)
}

function Set-MongoContainer {
  # Le mot de passe n'est pris en compte qu'à la création de la base : on garde celui qui existe.
  $password = Get-EnvValue 'MONGO_PASSWORD'
  if (-not $password) {
    $bytes = New-Object byte[] 24
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    $random.GetBytes($bytes)
    $password = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  }
  Set-EnvValue 'MONGO_PASSWORD' $password
  Set-EnvValue 'COMPOSE_PROFILES' 'mongo'
  Set-EnvValue 'MONGODB_URI' "'mongodb://ologicweb:$password@mongo:27017/ologicweb?authSource=admin'"
  if (-not (Get-EnvValue 'MONGO_IMAGE') -and $env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -and -not (Test-Avx)) {
    Warn "ce processeur n'a pas AVX, exigé par MongoDB 5 et plus : MongoDB 4.4 sera utilisé (plus maintenu)."
    Set-EnvValue 'MONGO_IMAGE' 'mongo:4.4'
  }
}

# --- Installation native ------------------------------------------------------

function Get-NodeVersion {
  if (-not (Has 'node.exe') -or -not (Has 'npm.cmd')) { return $null }
  return [version]((& node.exe -p 'process.versions.node').Trim() -replace '-.*$', '')
}

function Install-Node {
  if (Has 'winget.exe') {
    Say 'Installation de Node.js avec winget'
    & winget.exe install --exact --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    Update-Path
    $version = Get-NodeVersion
    if ($version -and $version -ge $NodeMin) { return }
    Warn "winget n'a pas fourni une version suffisante : téléchargement depuis nodejs.org."
  }
  if (-not (Test-Admin)) { throw "L'installation de Node.js demande les droits administrateur : relancez PowerShell « en tant qu'administrateur »." }
  Say 'Installation de Node.js depuis nodejs.org'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $arch = 'x64'
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { $arch = 'arm64' }
  $base = "https://nodejs.org/dist/latest-v$($NodeMin.Major).x"
  $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
  if ($sums -notmatch "([0-9a-f]{64})\s+(node-v[\d.]+-$arch\.msi)") { throw "Installateur Node.js introuvable pour $arch." }
  $hash = $Matches[1]
  $file = Join-Path $env:TEMP $Matches[2]
  Invoke-WebRequest -UseBasicParsing "$base/$($Matches[2])" -OutFile $file
  if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $hash) { throw 'Somme de contrôle incorrecte : installateur rejeté.' }
  $msi = Start-Process msiexec.exe -ArgumentList '/i', "`"$file`"", '/passive', '/norestart' -Wait -PassThru
  if (@(0, 3010) -notcontains $msi.ExitCode) { throw "L'installation de Node.js a échoué (code $($msi.ExitCode))." }
  Remove-Item $file
  Update-Path
}

# Arrête la tâche et le serveur de ce dossier : leurs fichiers sont verrouillés pendant la compilation.
function Stop-App {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Say 'Arrêt de la tâche OlogicWeb le temps de la compilation'
    Stop-ScheduledTask -TaskName $TaskName
    $server = Join-Path $AppDir 'apps\server\dist\server.js'
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($server) } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  }
}

function Build-App {
  Say 'Installation des dépendances et compilation'
  # Met de côté le téléchargement de MongoDB pour les tests, et garde les outils de compilation.
  $env:MONGOMS_DISABLE_POSTINSTALL = '1'
  $nodeEnv = $env:NODE_ENV
  Push-Location $AppDir
  try {
    $env:NODE_ENV = 'development'
    Invoke-Checked 'npm.cmd' @('ci', '--no-audit', '--no-fund')
    $env:NODE_ENV = $null
    Invoke-Checked 'npm.cmd' @('run', 'build')
  } finally {
    $env:NODE_ENV = $nodeEnv
    Pop-Location
  }
}

function Grant-Access($path, $rights) {
  Invoke-Checked 'icacls.exe' @($path, '/grant', "*S-1-5-19:$rights", '/q')
}

function Install-Task {
  $node = (Get-Command node.exe).Source
  if ($node.StartsWith($env:USERPROFILE, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Node.js est installé dans votre profil ($node), inaccessible à la tâche. Installez Node.js pour toute la machine, ou utilisez -NoService."
  }
  Say 'Démarrage automatique (tâche planifiée « OlogicWeb », compte SERVICE LOCAL)'
  $logs = Join-Path $AppDir 'logs'
  New-Item -ItemType Directory -Force $logs | Out-Null

  # SERVICE LOCAL (S-1-5-19) : lecture du projet, écriture seulement dans les données et le journal.
  Grant-Access $AppDir '(OI)(CI)RX'
  Grant-Access $EnvFile 'R'
  Grant-Access $logs '(OI)(CI)M'
  if (-not (Get-EnvValue 'MONGODB_URI')) {
    $data = Get-EnvValue 'DATA_DIR'
    if (-not $data) { $data = 'data' }
    $data = Resolve-AppPath $data
    New-Item -ItemType Directory -Force $data | Out-Null
    Grant-Access $data '(OI)(CI)M'
  }
  $sqlite = Get-EnvValue 'SQLITE_PATH'
  if ($sqlite) {
    # SQLite écrit aussi des fichiers à côté de la base : son dossier doit être modifiable.
    $folder = Split-Path -Parent ([IO.Path]::GetFullPath((Resolve-AppPath $sqlite)))
    if ($folder.TrimEnd('\') -eq $AppDir.TrimEnd('\')) { throw 'SQLITE_PATH doit être dans un dossier à part, par exemple data/ologicweb.db.' }
    New-Item -ItemType Directory -Force $folder | Out-Null
    Grant-Access $folder '(OI)(CI)M'
  }
  $backup = Get-EnvValue 'BACKUP_DIR'
  if ($backup) {
    $backup = Resolve-AppPath $backup
    New-Item -ItemType Directory -Force $backup | Out-Null
    Grant-Access $backup '(OI)(CI)M'
  }

  $log = Join-Path $logs 'ologicweb.log'
  $server = Join-Path $AppDir 'apps\server\dist\server.js'
  $command = "/d /s /c `"`"$node`" `"--env-file=$EnvFile`" `"$server`" >> `"$log`" 2>&1`""
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument $command -WorkingDirectory $AppDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  # Le nom du compte dépend de la langue de Windows.
  $account = (New-Object Security.Principal.SecurityIdentifier('S-1-5-19')).Translate([Security.Principal.NTAccount]).Value
  $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType ServiceAccount
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName

  if (-not (Get-NetFirewallRule -DisplayName $TaskName -ErrorAction SilentlyContinue)) {
    if (Confirm-Step "Autoriser le port $SitePort dans le pare-feu Windows (accès depuis d'autres machines) ?") {
      New-NetFirewallRule -DisplayName $TaskName -Direction Inbound -Protocol TCP -LocalPort $SitePort -Action Allow | Out-Null
    }
  } else {
    Set-NetFirewallRule -DisplayName $TaskName -LocalPort $SitePort
  }
}

function Test-Site {
  try { Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$SitePort/api/setup" -TimeoutSec 3 | Out-Null; return $true }
  catch { return $false }
}

function Show-Address($log) {
  $url = Get-EnvValue 'PUBLIC_URL'
  if (-not $url) { $url = "http://localhost:$SitePort" }
  Info "Adresse : $url"
  $token = $null
  foreach ($line in $log) { if ("$line" -match "Jeton d'installation : *([0-9a-f]+)") { $token = $Matches[1] } }
  if ($token) {
    Info "Première installation : $url/admin/setup"
    Info "Jeton d'installation  : $token"
  } else {
    Info "Administration : $url/admin/"
  }
}

function Install-Native {
  $hasTask = [bool](Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)
  $useService = $Service.IsPresent
  if (-not $Service -and -not $NoService) {
    if ($hasTask) { $useService = $true }
    elseif (Test-Admin) { $useService = Confirm-Step 'Démarrer OlogicWeb avec Windows (tâche planifiée) ?' }
    else { Info 'Démarrage avec Windows non proposé : il demande PowerShell « en tant qu''administrateur ».' }
  }
  if (($useService -or $hasTask) -and -not (Test-Admin)) {
    throw "La tâche planifiée demande les droits administrateur : relancez PowerShell « en tant qu'administrateur »."
  }

  $version = Get-NodeVersion
  if (-not $version -or $version -lt $NodeMin) {
    $found = ''
    if ($version) { $found = " (trouvé : $version)" }
    if (-not (Confirm-Step "Node.js $NodeMin ou plus est requis$found. L'installer ?")) { throw 'Node.js est requis.' }
    Install-Node
    $version = Get-NodeVersion
    if (-not $version -or $version -lt $NodeMin) { throw 'Node.js reste introuvable ou trop ancien : ouvrez une nouvelle fenêtre PowerShell et relancez.' }
  }
  Info "Node.js $version"

  Set-Configuration
  Stop-App
  Build-App

  if ($useService) {
    Install-Task
    $ready = $false
    for ($i = 0; $i -lt 30 -and -not $ready; $i++) {
      Start-Sleep -Seconds 1
      $ready = Test-Site
    }
    $log = Join-Path $AppDir 'logs\ologicweb.log'
    if (-not $ready) { throw "Le serveur ne répond pas. Journal : $log" }
    Say 'OlogicWeb est installé et démarré'
    Show-Address (Get-Content $log -Tail 30 -Encoding UTF8)
    Info "Journal : $log"
  } else {
    if ($hasTask) { Warn "la tâche « $TaskName » reste arrêtée : Start-ScheduledTask $TaskName" }
    Say 'OlogicWeb est installé'
    Info "Démarrage : cd `"$AppDir`" ; npm start"
    Info "La console affichera l'adresse /admin/setup et le jeton d'installation."
  }
}

# --- Installation avec Docker -------------------------------------------------

function Invoke-Compose {
  Invoke-Checked 'docker.exe' (@('compose', '--project-directory', $AppDir) + $args)
}

function Install-WithDocker {
  if (-not (Has 'docker.exe')) {
    if (-not (Has 'winget.exe')) { throw 'Docker est absent. Installez Docker Desktop (https://docs.docker.com/desktop/setup/install/windows-install/), puis relancez.' }
    if (-not (Confirm-Step "Docker est absent. Installer Docker Desktop (voir ses conditions d'utilisation) ?")) { throw 'Docker est requis.' }
    Invoke-Checked 'winget.exe' @('install', '--exact', '--id', 'Docker.DockerDesktop', '--accept-package-agreements', '--accept-source-agreements')
    Say 'Docker Desktop est installé'
    Info 'Redémarrez Windows si demandé, lancez Docker Desktop, attendez qu''il soit prêt, puis relancez ce script.'
    return
  }
  if (-not (Test-Command 'docker.exe' @('info'))) { throw 'Docker ne répond pas : lancez Docker Desktop, attendez qu''il soit prêt, puis relancez.' }
  if (-not (Test-Command 'docker.exe' @('compose', 'version'))) { throw 'Docker Compose v2 est absent : mettez Docker Desktop à jour.' }

  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Warn "la tâche « $TaskName » de l'installation native occupe sans doute le port : Unregister-ScheduledTask $TaskName"
  }

  Set-Configuration
  $sqlite = Get-EnvValue 'SQLITE_PATH'
  if ($sqlite -and $sqlite -ne 'data/ologicweb.db') {
    Warn "avec Docker, la base SQLite est toujours data/ologicweb.db dans le volume : SQLITE_PATH sert seulement à choisir ce mode."
  }
  if (-not (Get-EnvValue 'MONGODB_URI') -and (Test-Path (Join-Path $AppDir 'data'))) {
    Warn "le dossier data\ de cette machine n'est pas repris : le conteneur utilise son propre volume (voir README.md)."
  }
  $backup = Get-EnvValue 'BACKUP_DIR'
  if ($backup) {
    if (-not [IO.Path]::IsPathRooted($backup)) { throw 'Avec Docker, BACKUP_DIR doit être un chemin absolu.' }
    New-Item -ItemType Directory -Force $backup | Out-Null
  }

  Say "Construction de l'image et démarrage"
  Invoke-Compose up -d --build

  $probe = "fetch('http://127.0.0.1:3000/api/setup').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
  $ready = $false
  for ($i = 0; $i -lt 60 -and -not $ready; $i++) {
    Start-Sleep -Seconds 2
    $ready = Test-Command 'docker.exe' @('compose', '--project-directory', $AppDir, 'exec', '-T', 'app', 'node', '-e', $probe)
  }
  if (-not $ready) { throw 'Le conteneur ne répond pas. Journal : docker compose logs app' }

  Say 'OlogicWeb est installé et démarré'
  Show-Address (Invoke-Compose logs --no-color --no-log-prefix --tail 30 app)
  Info 'Journal : docker compose logs -f app'
  Info 'Arrêt   : docker compose down   (les données restent dans les volumes)'
}

# --- Exécution ----------------------------------------------------------------

try {
  if (-not (Test-Path (Join-Path $AppDir 'package.json'))) { throw "Lancez ce script depuis le dossier d'OlogicWeb." }
  if (-not $Mode) {
    Write-Host 'Comment installer OlogicWeb ?'
    Write-Host '  1) En natif (Node.js sur cette machine)'
    Write-Host '  2) Avec Docker'
    switch (Ask 'Choix' '1') {
      '1' { $Mode = 'native' }
      '2' { $Mode = 'docker' }
      default { throw 'Choix invalide.' }
    }
  }
  if ($Mode -eq 'native') { Install-Native } else { Install-WithDocker }
} catch {
  Write-Host "Erreur : $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
