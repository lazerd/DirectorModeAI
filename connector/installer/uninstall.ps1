# ClubMode Connector: remove it from this computer (program, shortcuts, and its saved logins/pairing).
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ClubMode Connector'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*ClubMode Connector*connector.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep 1
foreach ($dir in @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  $l = Join-Path $dir 'ClubMode Connector.lnk'; if (Test-Path $l) { Remove-Item $l }
}
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
$data = Join-Path $env:LOCALAPPDATA 'ClubMode Connector'
if (Test-Path $data) { Remove-Item -Recurse -Force $data }
'removed'
