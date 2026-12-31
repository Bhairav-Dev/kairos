<#
Prepares a Qwen4-35B-A3B build whose files are already in Kairos's models folder, so that it appears in Kairos > Models.

Nothing is downloaded (its web access is closed) and the model is not started: no graphics memory is used. It writes the engine's
own view of the model beside its files (for UD-Q6_K_XL about 32.5 GB) and one settings file. Kairos's other models are not
changed.

  powershell -File scripts\prepare-model.ps1 [-Model UD-Q6_K_XL] [-Context 131072] [-Draft on|off] [-AppDir <folder of Kairos.exe>]

Run it from a normal terminal: a packaged app that starts it can have its writes to %LOCALAPPDATA% redirected to a private
copy that Kairos would never see. scripts\fetch-model.py gets the files.
#>
[CmdletBinding()]
param(
  [string]$Model = 'UD-Q6_K_XL',
  [int]$Context = 131072,
  # The draft layer guesses words ahead and makes answers faster. The GSQ-RCO files hold their own; for an Unsloth build it has to be downloaded first.
  [ValidateSet('on', 'off')][string]$Draft = $(if ($Model -like 'GSQ-RCO-*') { 'on' } else { 'off' }),
  [string]$AppDir = "$env:USERPROFILE\Documents\Kairos-App",
  [string]$Kairos = "$env:LOCALAPPDATA\Kairos",
  [string]$KairosData = "$env:USERPROFILE\Documents\KairosData"
)
$ErrorActionPreference = 'Stop'
$control = Join-Path $AppDir 'control'
$python = Join-Path $control 'python\python.exe'
foreach ($path in $python, (Join-Path $KairosData 'models\qwen4-35b-a3b'), (Join-Path $control 'setup.py'), (Join-Path $Kairos 'app-settings.json')) {
  if (-not (Test-Path -LiteralPath $path)) { throw "Not found: $path" }
}
# the same folders the app gives its engine tools (app/host/server/control-runtime.mjs)
$env:STRATA_INSTALL_DIR = Join-Path $Kairos 'install'
$env:STRATA_COMPONENTS_DIR = Join-Path $Kairos 'components'
$env:STRATA_SETTINGS_FILE = Join-Path $Kairos 'app-settings.json'
$env:STRATA_CONTROL_DIR = $control
$env:STRATA_CONTROL_INSTALL = '1'
Remove-Item Env:STRATA_NO_ACQUIRE -ErrorAction SilentlyContinue   # it also forbids the conversion itself
# no downloads: web requests go to a closed local port, so a missing file is an error and not a surprise download
foreach ($name in 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY') { Set-Item "Env:$name" 'http://127.0.0.1:9' }
$env:NO_PROXY = ''
$env:PYTHONNOUSERSITE = '1'
$env:PYTHONUTF8 = '1'
$env:PYTHONUNBUFFERED = '1'
$started = Get-Date
Push-Location $control
try {
  & $python -B setup.py --setup --family qwen4-35b-a3b --model $Model --data-dir $KairosData --context $Context --kv int8 --vision yes `
    --vram-reserve-mib 1024 --effort high --mtp $Draft --yes --no-start --no-browser
  $code = $LASTEXITCODE
} finally { Pop-Location }
if ($code) { Write-Host "Not prepared (exit $code)."; exit $code }
"Prepared $Model in $([Math]::Round(((Get-Date) - $started).TotalMinutes, 1)) minutes. Open Kairos > Models to load it."
