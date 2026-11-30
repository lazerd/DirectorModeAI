# ClubMode Connector: remove it from this computer (program, shortcuts, and its saved logins/pairing).
# Charge files already saved in Desktop\ClubMode Imports are yours and are left alone.
$dest = Join-Path $env:LOCALAPPDATA 'Programs\ClubMode Connector'
$data = Join-Path $env:LOCALAPPDATA 'ClubMode Connector'

# Stop the program, and any browser window it opened that is still using its saved logins.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*ClubMode Connector*connector.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$data\profiles*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep 1

# Tell ClubMode to turn this computer's key off for good, so a copy of it is worthless.
try {
  $key = (Get-Content (Join-Path $data 'config.json') -Raw -ErrorAction Stop | ConvertFrom-Json).key
  if ($key) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-RestMethod -Method Delete -Uri 'https://clubmode.ai/api/bridge/pair' -Headers @{ Authorization = "Bearer $key" } -TimeoutSec 15 | Out-Null
  }
} catch {}

foreach ($dir in @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  foreach ($name in @('ClubMode Connector.lnk', 'Remove ClubMode Connector.lnk')) {
    $l = Join-Path $dir $name; if (Test-Path $l) { Remove-Item $l -Force }
  }
}
Set-Location $env:TEMP
if (Test-Path $data) { Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue }
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest -ErrorAction SilentlyContinue }
if ((Test-Path $data) -or (Test-Path $dest)) { 'some files were in use: restart the computer and run this again' } else { 'removed' }
