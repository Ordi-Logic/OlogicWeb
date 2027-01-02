# Essai de l'installateur sur une machine jetable (GitHub Actions) : installe, utilise, met à jour et désinstalle.
# ATTENTION : crée un compte d'essai et laisse des données dans ProgramData. Ne pas lancer sur une vraie installation.
param([Parameter(Mandatory)][string]$Setup)

$ErrorActionPreference = 'Stop'
$Data = Join-Path $env:ProgramData 'OlogicWeb'
$App = Join-Path $env:ProgramFiles 'OlogicWeb'
$Site = 'http://127.0.0.1:3000'
if (Test-Path $Data) { throw "$Data existe déjà : ce n'est pas une machine jetable." }

function Check($condition, $message) {
  if (-not $condition) { throw "Échec : $message" }
  Write-Host "ok  $message"
}

function Install($file, [string[]]$arguments) {
  $process = Start-Process $file -ArgumentList (@('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') + $arguments) -Wait -PassThru
  Check ($process.ExitCode -eq 0) "$(Split-Path -Leaf $file) se termine sans erreur"
}

function Wait-Site {
  for ($i = 0; $i -lt 60; $i++) {
    try { return Invoke-RestMethod "$Site/api/setup" -TimeoutSec 3 } catch { Start-Sleep -Seconds 1 }
  }
  Get-Content "$Data\logs\*" -ErrorAction SilentlyContinue
  throw 'Le serveur ne répond pas.'
}

Install $Setup @('/STORAGE=files', '/PORT=3000', '/TELEMETRY=0', "/LOG=$env:TEMP\ologicweb-setup.log")
Check ((Wait-Site).needed) 'le site attend son premier administrateur'
$service = Get-CimInstance Win32_Service -Filter "Name='OlogicWeb'"
Check ($service.State -eq 'Running' -and $service.StartMode -eq 'Auto') 'le service tourne et démarre avec Windows'
Check ($service.StartName -eq 'NT AUTHORITY\LocalService') 'le service utilise le compte SERVICE LOCAL'
$users = (Get-Acl $Data).Access | Where-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -in 'S-1-5-32-545', 'S-1-1-0', 'S-1-5-11' }
Check (-not $users) 'les utilisateurs ordinaires n''ont pas accès aux données'

$token = [regex]::Matches((Get-Content "$Data\logs\OlogicWeb.out.log" -Raw -Encoding utf8), 'installation : ([0-9a-f]{8,})')[-1].Groups[1].Value
$headers = @{ origin = $Site }
$account = @{ token = $token; siteName = 'Essai'; name = 'Essai'; email = 'essai@exemple.com'; password = "Essai-$([guid]::NewGuid())"; telemetry = $false }
Invoke-RestMethod "$Site/api/setup" -Method Post -ContentType 'application/json' -Body ($account | ConvertTo-Json) -Headers $headers -SessionVariable session | Out-Null
Check $true 'le premier administrateur est créé avec le jeton du journal'

# Une image assez large pour que sharp en tire une variante WebP.
Add-Type -AssemblyName System.Drawing
$image = Join-Path $env:TEMP 'essai.png'
$bitmap = New-Object System.Drawing.Bitmap 1200, 600
$bitmap.Save($image, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
$media = Invoke-RestMethod "$Site/api/media" -Method Post -Form @{ file = Get-Item $image } -Headers $headers -WebSession $session
$url = @($media)[0].url
$variant = Invoke-WebRequest "$Site$($url)?w=480"
Check ($variant.Headers['Content-Type'] -match 'image/webp') 'sharp redimensionne une image'

Stop-Service OlogicWeb
Check (-not (Test-Path "$Data\data\.lock")) 'l''arrêt du service ferme proprement le stockage'
Start-Service OlogicWeb
Wait-Site | Out-Null

# Arrêt brutal : le service doit revenir seul, malgré le verrou resté en place.
$before = (Get-CimInstance Win32_Service -Filter "Name='OlogicWeb'").ProcessId
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ParentProcessId -eq $before } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 20
Check (-not (Wait-Site).needed) 'le service redémarre après un arrêt brutal'

Install $Setup @()
Check (-not (Wait-Site).needed) 'la mise à jour garde le site'
Check (@(Get-ChildItem "$Data\backups" -Directory).Count -ge 1) 'une sauvegarde existe après la mise à jour'

Install "$App\unins000.exe" @()
Check (-not (Get-Service OlogicWeb -ErrorAction SilentlyContinue)) 'la désinstallation retire le service'
Check (Test-Path "$Data\data\users") 'la désinstallation garde les données'
