$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$bat = Join-Path $root 'zaloha.bat'

if (-not (Test-Path -LiteralPath $bat)) {
  throw "Soubor zaloha.bat nebyl nalezen: $bat"
}

$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $bat + '" --quiet')
$trigger = New-ScheduledTaskTrigger -Daily -At '20:00'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable

Register-ScheduledTask `
  -TaskName 'BARA zaloha' `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description 'Kazdodenni zaloha databaze BARA z Turso do slozky Google Disku.' `
  -Force | Out-Null

Write-Host 'Ukol "BARA zaloha" byl vytvoren (kazdy den ve 20:00).'
