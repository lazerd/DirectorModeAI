# Build ClubMode-Connector-Setup.exe (IExpress, built into Windows: no tools to download).
#   powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $root 'dist'
$stage = Join-Path $out 'stage'
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path "$stage\app" | Out-Null

# The app: this computer's node.exe (official Node.js build, MIT), the connector, playwright-core
# (drives the club's own Chrome or Edge; no browser download).
Copy-Item (Get-Command node).Source "$stage\app\node.exe"
Copy-Item "$root\connector.js", "$root\package.json", "$root\installer\launch.vbs", "$root\installer\uninstall.ps1" "$stage\app\"
Copy-Item -Recurse "$root\node_modules" "$stage\app\node_modules"
Compress-Archive -Path "$stage\app\*" -DestinationPath "$stage\payload.zip" -Force
Copy-Item "$root\installer\setup.ps1", "$root\installer\setup.cmd" $stage

$exe = Join-Path $out 'ClubMode-Connector-Setup.exe'
$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=0
HideExtractAnimation=1
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=%InstallPrompt%
DisplayLicense=%DisplayLicense%
FinishMessage=%FinishMessage%
TargetName=%TargetName%
FriendlyName=%FriendlyName%
AppLaunched=%AppLaunched%
PostInstallCmd=%PostInstallCmd%
AdminQuietInstCmd=%AdminQuietInstCmd%
UserQuietInstCmd=%UserQuietInstCmd%
SourceFiles=SourceFiles
[Strings]
InstallPrompt=
DisplayLicense=
FinishMessage="ClubMode Connector is installed. Its page is open in your browser: text the code from your phone."
TargetName="$exe"
FriendlyName="ClubMode Connector"
AppLaunched="cmd /c .\setup.cmd"
PostInstallCmd="<None>"
AdminQuietInstCmd="cmd /c .\setup.cmd"
UserQuietInstCmd="cmd /c .\setup.cmd"
FILE0="payload.zip"
FILE1="setup.ps1"
FILE2="setup.cmd"
[SourceFiles]
SourceFiles0=$stage\
[SourceFiles0]
%FILE0%=
%FILE1%=
%FILE2%=
"@
$sedFile = Join-Path $stage 'connector.sed'
Set-Content -Path $sedFile -Value $sed -Encoding ascii
Start-Process -Wait -NoNewWindow "$env:WINDIR\System32\iexpress.exe" -ArgumentList '/N', '/Q', $sedFile
Get-Item $exe | Select-Object Name, @{n='MB';e={[math]::Round($_.Length/1MB,1)}}
