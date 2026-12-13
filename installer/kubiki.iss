; Инсталлятор «Покер на кубиках». Сборка: ISCC.exe installer\kubiki.iss (после build.ps1)
; Ставится в профиль пользователя: права администратора не нужны, программа может писать рядом с собой.
#define AppName "Покер на кубиках"
#define AppVersion "1.0.4"
#define AppExe "Покер на кубиках.exe"
#define SetupBase "Poker-na-kubikah-Setup"

[Setup]
AppId={{7C4B2A91-3F5D-4E08-9B6A-5D2E81C47A06}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppName}
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=no
PrivilegesRequired=lowest
OutputDir=output
OutputBaseFilename={#SetupBase}
SetupIconFile=..\src\app.ico
UninstallDisplayIcon={app}\{#AppExe}
Compression=lzma2/normal
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; Партия игрока живёт в data\ рядом с программой: в установщик она не попадает и при
; обновлении не перезаписывается — иначе у человека пропадёт счёт.
Source: "..\dist\Покер на кубиках\*"; DestDir: "{app}"; Excludes: "data,data\*,port.txt,log.txt"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; Обновление, запущенное из самой программы: тихо ставится и снова открывает игру
Filename: "{app}\{#AppExe}"; Flags: nowait skipifnotsilent

[UninstallDelete]
; Логи и временные файлы программы. Папку data с партией при удалении оставляем намеренно.
Type: files; Name: "{app}\log.txt"
Type: files; Name: "{app}\port.txt"
