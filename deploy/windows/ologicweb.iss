; Installateur Windows d'OlogicWeb (Inno Setup 6.3 ou plus récent).
; Préparer d'abord le contenu : npm run package:windows, puis compiler ce fichier avec ISCC.
;
; Installation silencieuse : /VERYSILENT /SUPPRESSMSGBOXES, avec au besoin /PORT=3000
; /STORAGE=files|sqlite|mongo /MONGOURI=... /FIREWALL=1 /TELEMETRY=0 /IMPORT=1

#include "..\..\build\windows\version.iss"

[Setup]
AppId={{6F0B7C2E-3D4A-4B8E-9C61-2A7E5D1F8B34}
AppName=OlogicWeb
AppVersion={#Version}
AppPublisher=Ordi-Logic
AppPublisherURL=https://www.ordilogic.ca
DefaultDirName={autopf}\OlogicWeb
DefaultGroupName=OlogicWeb
; Dossier imposé : ailleurs, des utilisateurs pourraient modifier le programme que le service exécute.
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
LicenseFile=..\..\build\windows\app\LICENSE.txt
OutputDir=..\..\build\windows
OutputBaseFilename=OlogicWeb-Setup-{#Version}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[InstallDelete]
; Les fichiers d'une version précédente ne doivent pas rester.
Type: filesandordirs; Name: "{app}\apps"
Type: filesandordirs; Name: "{app}\node_modules"

[Files]
Source: "..\..\build\windows\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[INI]
Filename: "{app}\Administration.url"; Section: "InternetShortcut"; Key: "URL"; String: "{code:AdminUrl}"

[Icons]
Name: "{group}\Administration"; Filename: "{app}\Administration.url"
Name: "{group}\Journaux"; Filename: "{app}\outils\ologicweb.cmd"; Parameters: "journaux"
Name: "{group}\Jeton d'installation"; Filename: "{app}\outils\ologicweb.cmd"; Parameters: "jeton"
Name: "{group}\Réinitialiser un mot de passe"; Filename: "{app}\outils\ologicweb.cmd"; Parameters: "mot-de-passe"
Name: "{group}\Sauvegarder maintenant"; Filename: "{app}\outils\ologicweb.cmd"; Parameters: "sauvegarde"

[Run]
Filename: "{code:AdminUrl}"; Description: "Ouvrir l'administration"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
; Les données restent dans ProgramData.
Filename: "{sys}\net.exe"; Parameters: "stop OlogicWeb"; Flags: runhidden; RunOnceId: "stop"
Filename: "{app}\OlogicWeb.exe"; Parameters: "uninstall"; Flags: runhidden; RunOnceId: "service"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=OlogicWeb"; Flags: runhidden; RunOnceId: "parefeu"

[UninstallDelete]
Type: files; Name: "{app}\Administration.url"

[Code]
const
  MarkerKey = 'SOFTWARE\OlogicWeb';
  TaskName = 'OlogicWeb';

var
  PortPage, MongoPage: TInputQueryWizardPage;
  StoragePage, OptionsPage, ImportPage: TInputOptionWizardPage;
  OldDir, Token, Problem: String;

function DataRoot: String;
begin
  Result := ExpandConstant('{commonappdata}\OlogicWeb');
end;

function Configured: Boolean;
begin
  Result := FileExists(DataRoot + '\.env');
end;

function Run(const FileName, Params: String): Integer;
begin
  if not Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, Result) then
    Result := -1;
end;

function PowerShell(const Command: String): Integer;
begin
  Result := Run(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -ExecutionPolicy Bypass -Command "' + Command + '"');
end;

function ServiceExists: Boolean;
begin
  Result := Run(ExpandConstant('{sys}\sc.exe'), 'query OlogicWeb') = 0;
end;

{ Dossier de l'installation faite par install.ps1, reconnue à sa tâche planifiée. }
function FindOldInstall: String;
var
  Output: String;
  Lines: TArrayOfString;
begin
  Result := '';
  Output := ExpandConstant('{tmp}\ancienne.txt');
  PowerShell('$t = Get-ScheduledTask -TaskName ' + TaskName + ' -ErrorAction SilentlyContinue; if ($t) { Set-Content -Encoding UTF8 -LiteralPath ''' + Output + ''' $t.Actions[0].WorkingDirectory }');
  if LoadStringsFromFile(Output, Lines) and (GetArrayLength(Lines) > 0) then
    Result := Trim(Lines[0]);
  if (Result <> '') and not FileExists(Result + '\apps\server\dist\server.js') then
    Result := '';
end;

function Importing: Boolean;
begin
  Result := (OldDir <> '') and not Configured and ImportPage.Values[0];
end;

function EnvPort(const FileName: String): String;
var
  Lines: TArrayOfString;
  I: Integer;
  Line: String;
begin
  Result := '';
  if LoadStringsFromFile(FileName, Lines) then
    for I := 0 to GetArrayLength(Lines) - 1 do
    begin
      Line := Trim(Lines[I]);
      if Pos('PORT=', Line) = 1 then
        Result := Trim(Copy(Line, 6, Length(Line)));
    end;
end;

function SitePort: String;
begin
  if Configured then
    Result := EnvPort(DataRoot + '\.env')
  else if Importing then
    Result := EnvPort(OldDir + '\.env')
  else
    Result := Trim(PortPage.Values[0]);
  if Result = '' then
    Result := '3000';
end;

function AdminUrl(Param: String): String;
begin
  Result := 'http://localhost:' + SitePort + '/admin/';
end;

function Storage: String;
begin
  case StoragePage.SelectedValueIndex of
    1: Result := 'sqlite';
    2: Result := 'mongo';
  else
    Result := 'files';
  end;
end;

procedure InitializeWizard;
var
  Param: String;
begin
  OldDir := FindOldInstall;

  ImportPage := CreateInputOptionPage(wpLicense, 'Installation existante', 'OlogicWeb est déjà installé par script sur cette machine.',
    'Dossier : ' + OldDir + #13#10#13#10 + 'La tâche planifiée sera retirée, et les réglages et les données copiés. Le dossier d''origine reste tel quel.', False, False);
  ImportPage.Add('Remplacer cette installation et reprendre ses données');
  { En mode silencieux, rien n'est remplacé sans le demander. }
  if WizardSilent then
    ImportPage.Values[0] := ExpandConstant('{param:IMPORT|0}') = '1'
  else
    ImportPage.Values[0] := ExpandConstant('{param:IMPORT|1}') = '1';

  PortPage := CreateInputQueryPage(ImportPage.ID, 'Port du site', 'Sur quel port le site doit-il répondre ?', '');
  PortPage.Add('Port :', False);
  PortPage.Values[0] := ExpandConstant('{param:PORT|3000}');

  StoragePage := CreateInputOptionPage(PortPage.ID, 'Données', 'Où enregistrer le contenu du site ?', '', True, False);
  StoragePage.Add('Dans des dossiers (rien à installer)');
  StoragePage.Add('Dans une base SQLite, un seul fichier (rien à installer)');
  StoragePage.Add('Sur un serveur MongoDB existant');
  Param := Lowercase(ExpandConstant('{param:STORAGE|files}'));
  if Param = 'sqlite' then
    StoragePage.SelectedValueIndex := 1
  else if Param = 'mongo' then
    StoragePage.SelectedValueIndex := 2
  else
    StoragePage.SelectedValueIndex := 0;

  MongoPage := CreateInputQueryPage(StoragePage.ID, 'Serveur MongoDB', 'Adresse du serveur, avec le nom de la base',
    'Exemple : mongodb://utilisateur:motdepasse@hote:27017/ologicweb?authSource=admin');
  MongoPage.Add('Adresse :', False);
  MongoPage.Values[0] := ExpandConstant('{param:MONGOURI|}');

  OptionsPage := CreateInputOptionPage(MongoPage.ID, 'Options', 'Réseau et licence', '', False, False);
  OptionsPage.Add('Autoriser l''accès depuis d''autres machines (pare-feu Windows)');
  OptionsPage.Add('Envoyer chaque jour à Ordi-Logic la version, le matériel et l''état de la licence (aucun contenu)');
  OptionsPage.Values[0] := ExpandConstant('{param:FIREWALL|0}') = '1';
  OptionsPage.Values[1] := ExpandConstant('{param:TELEMETRY|1}') <> '0';
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if PageID = ImportPage.ID then
    Result := Configured or (OldDir = '')
  else if (PageID = PortPage.ID) or (PageID = StoragePage.ID) then
    Result := Configured or Importing
  else if PageID = MongoPage.ID then
    Result := Configured or Importing or (Storage <> 'mongo')
  else if PageID = OptionsPage.ID then
    Result := Configured;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Port: Integer;
begin
  Result := True;
  if CurPageID = PortPage.ID then
  begin
    Port := StrToIntDef(Trim(PortPage.Values[0]), 0);
    if (Port < 1) or (Port > 65535) then
    begin
      SuppressibleMsgBox('Indiquez un port entre 1 et 65535.', mbError, MB_OK, IDOK);
      Result := False;
    end;
  end;
  if (CurPageID = MongoPage.ID) and (Pos('mongodb://', MongoPage.Values[0]) <> 1) and (Pos('mongodb+srv://', MongoPage.Values[0]) <> 1) then
  begin
    SuppressibleMsgBox('L''adresse doit commencer par mongodb:// ou mongodb+srv://', mbError, MB_OK, IDOK);
    Result := False;
  end;
end;

function DirIsEmpty(const Dir: String): Boolean;
var
  Found: TFindRec;
begin
  Result := True;
  if FindFirst(Dir + '\*', Found) then
  try
    repeat
      if (Found.Name <> '.') and (Found.Name <> '..') then
        Result := False;
    until not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

{ Arrête le serveur et copie le site avant de remplacer le programme. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  { Tout utilisateur peut créer un dossier dans ProgramData : on n'y reprend pas un .env préparé par un autre. }
  if DirExists(DataRoot) and not DirIsEmpty(DataRoot) and not RegValueExists(HKLM, MarkerKey, 'DataSecured') then
  begin
    Result := 'Le dossier ' + DataRoot + ' existe déjà et ne vient pas de cet installateur. Renommez-le, puis relancez.';
    exit;
  end;
  if ServiceExists then
  begin
    Run(ExpandConstant('{sys}\net.exe'), 'stop OlogicWeb');
    if Configured and FileExists(ExpandConstant('{app}\apps\server\dist\backup-cli.js')) then
    begin
      if not Exec(ExpandConstant('{app}\node.exe'), '--env-file="' + DataRoot + '\.env" "' + ExpandConstant('{app}\apps\server\dist\backup-cli.js') + '" backup', '', SW_HIDE, ewWaitUntilTerminated, Code) then
        Code := -1;
      if (Code <> 0) and (SuppressibleMsgBox('La sauvegarde avant la mise à jour a échoué. Mettre à jour quand même ?', mbConfirmation, MB_YESNO, IDNO) <> IDYES) then
      begin
        Run(ExpandConstant('{sys}\net.exe'), 'start OlogicWeb');
        Result := 'Mise à jour annulée : la sauvegarde a échoué.';
        exit;
      end;
    end;
  end;
  { La tâche et son serveur sont arrêtés avant la copie des données. }
  if Importing then
    PowerShell('Stop-ScheduledTask -TaskName ' + TaskName + '; $s = ''' + OldDir + '\apps\server\dist\server.js''; Get-CimInstance Win32_Process | Where-Object { $_.Name -eq ''node.exe'' -and $_.CommandLine -and $_.CommandLine.Contains($s) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }');
end;

function Json(const Value: String): String;
var
  S: String;
begin
  S := Value;
  StringChangeEx(S, '\', '\\', True);
  StringChangeEx(S, '"', '\"', True);
  Result := '"' + S + '"';
end;

function JsonBool(Value: Boolean): String;
begin
  if Value then Result := 'true' else Result := 'false';
end;

function Configure: Boolean;
var
  Input, Source: String;
  Lines: TArrayOfString;
begin
  Source := '';
  if Importing then
    Source := OldDir;
  SetArrayLength(Lines, 1);
  Lines[0] := '{"dataRoot":' + Json(DataRoot) + ',"port":' + IntToStr(StrToIntDef(SitePort, 3000)) + ',"storage":' + Json(Storage) +
    ',"mongoUri":' + Json(Trim(MongoPage.Values[0])) + ',"telemetry":' + JsonBool(OptionsPage.Values[1]) + ',"importFrom":' + Json(Source) + '}';
  Input := ExpandConstant('{tmp}\configuration.json');
  Result := SaveStringsToUTF8File(Input, Lines, False) and
    (Run(ExpandConstant('{app}\node.exe'), '"' + ExpandConstant('{app}\outils\configure.mjs') + '" write "' + Input + '"') = 0);
  { Peut contenir le mot de passe de MongoDB. }
  DeleteFile(Input);
end;

{ SYSTÈME et Administrateurs : contrôle total; SERVICE LOCAL : modification. Identifiants indépendants de la langue. }
function SecureData: Boolean;
begin
  Result := ForceDirectories(DataRoot) and
    (Run(ExpandConstant('{sys}\icacls.exe'), '"' + DataRoot + '" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-19:(OI)(CI)M /q') = 0);
  if Result then
    RegWriteDWordValue(HKLM, MarkerKey, 'DataSecured', 1);
end;

procedure InstallService;
var
  Replace: Boolean;
  Output, Netsh: String;
  Value: AnsiString;
  Firewall: Cardinal;
begin
  if not SecureData then
  begin
    Problem := 'Les droits d''accès de ' + DataRoot + ' n''ont pas pu être réglés. Le service n''a pas été démarré.';
    exit;
  end;
  if not Configured then
  begin
    { Lu avant l'écriture du .env, qui change la réponse de Importing. }
    Replace := Importing;
    if OptionsPage.Values[0] then
      RegWriteDWordValue(HKLM, MarkerKey, 'Firewall', 1)
    else
      RegWriteDWordValue(HKLM, MarkerKey, 'Firewall', 0);
    if not Configure then
    begin
      Problem := 'La configuration n''a pas pu être écrite dans ' + DataRoot + '.';
      exit;
    end;
    { Les fichiers copiés reprennent les droits du dossier. }
    Run(ExpandConstant('{sys}\icacls.exe'), '"' + DataRoot + '\*" /reset /t /q');
    if Replace then
      PowerShell('Unregister-ScheduledTask -TaskName ' + TaskName + ' -Confirm:$false');
  end;
  if not ServiceExists then
  begin
    Run(ExpandConstant('{app}\OlogicWeb.exe'), 'install');
    { Aussi après une désinstallation, qui retire la règle : le choix est gardé dans le registre. }
    if RegQueryDWordValue(HKLM, MarkerKey, 'Firewall', Firewall) and (Firewall = 1) then
    begin
      Netsh := ExpandConstant('{sys}\netsh.exe');
      Run(Netsh, 'advfirewall firewall delete rule name=OlogicWeb');
      Run(Netsh, 'advfirewall firewall add rule name=OlogicWeb dir=in action=allow protocol=TCP localport=' + SitePort);
    end;
  end;
  Run(ExpandConstant('{sys}\sc.exe'), 'config OlogicWeb obj= "NT AUTHORITY\LocalService"');
  Run(ExpandConstant('{sys}\net.exe'), 'start OlogicWeb');

  Output := ExpandConstant('{tmp}\jeton.txt');
  if Run(ExpandConstant('{app}\node.exe'), '"' + ExpandConstant('{app}\outils\configure.mjs') + '" wait "' + DataRoot + '" "' + Output + '"') <> 0 then
    Problem := 'Le service ne répond pas. Consultez les journaux dans ' + DataRoot + '\logs.'
  else if LoadStringFromFile(Output, Value) then
    Token := Trim(String(Value));
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    WizardForm.StatusLabel.Caption := 'Démarrage du service OlogicWeb...';
    InstallService;
    if Problem <> '' then
    begin
      Log(Problem);
      SuppressibleMsgBox(Problem, mbError, MB_OK, IDOK);
    end;
  end;
end;

{ Dernière page : le jeton, dans une case d'où il se copie. }
procedure CurPageChanged(CurPageID: Integer);
var
  Box: TNewEdit;
begin
  if (CurPageID = wpFinished) and (Token <> '') then
  begin
    WizardForm.FinishedLabel.Caption := 'Pour créer le premier administrateur, ouvrez ' + AdminUrl('') + 'setup et collez ce jeton :';
    WizardForm.FinishedLabel.Height := ScaleY(60);
    Box := TNewEdit.Create(WizardForm);
    Box.Parent := WizardForm.FinishedPage;
    Box.SetBounds(WizardForm.FinishedLabel.Left, WizardForm.FinishedLabel.Top + WizardForm.FinishedLabel.Height, WizardForm.FinishedLabel.Width, ScaleY(23));
    Box.ReadOnly := True;
    Box.Text := Token;
    WizardForm.RunList.Top := Box.Top + Box.Height + ScaleY(16);
  end;
end;
