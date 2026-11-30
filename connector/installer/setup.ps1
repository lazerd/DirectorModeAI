# ClubMode Connector setup: no admin rights needed. Installs for this Windows user only.
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ClubMode Connector'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# Stop a running copy (an update), then put the new files in place.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*$dest*connector.js*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Expand-Archive -Path (Join-Path $here 'payload.zip') -DestinationPath $dest -Force

# Start with Windows (hidden), and a Start menu + desktop icon that opens its page.
$ws = New-Object -ComObject WScript.Shell
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'ClubMode Connector.lnk'
$s = $ws.CreateShortcut($startup); $s.TargetPath = 'wscript.exe'; $s.Arguments = "`"$dest\launch.vbs`""; $s.WorkingDirectory = $dest; $s.Save()
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  $s = $ws.CreateShortcut((Join-Path $dir 'ClubMode Connector.lnk'))
  $s.TargetPath = 'wscript.exe'; $s.Arguments = "`"$dest\launch.vbs`" --show"; $s.WorkingDirectory = $dest
  $s.IconLocation = "$dest\node.exe,0"; $s.Save()
}
# A Start menu entry that removes it completely (program, saved logins, pairing).
$s = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Remove ClubMode Connector.lnk'))
$s.TargetPath = 'powershell.exe'; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$dest\uninstall.ps1`""; $s.WorkingDirectory = $env:TEMP; $s.Save()

# Run it now: the page opens with the pairing code.
Start-Process wscript.exe -ArgumentList "`"$dest\launch.vbs`" --show"
