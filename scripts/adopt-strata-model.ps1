<#
Gives Kairos its own copy of a model and engine that an installed Strata already has, so nothing is downloaded again.

Kairos never reads Strata's folders by itself (app/host/server/kairos-env.mjs). This script is the one deliberate hand-over,
run by the owner. It only reads from Strata's folders. Files of 20 MB and more become hard links (a second name for the same
data on the disk: no extra space, and deleting either name leaves the other working); small files are copied, so settings
changed in one app never change the other.

  powershell -File scripts\adopt-strata-model.ps1 [-Model qwen4-35b-a3b-gsq-rco-iq2_s] [-AppDir <folder of Kairos.exe>] [-WhatIf]

Run it from a normal terminal or Explorer. A packaged app (for example one that starts this script for you) can have its
writes to %LOCALAPPDATA% redirected to a private copy that Kairos would never see.
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$Model = 'qwen4-35b-a3b-gsq-rco-iq2_s',
  [string]$AppDir = "$env:USERPROFILE\Documents\Kairos-App",
  [string]$Strata = "$env:LOCALAPPDATA\Strata",
  [string]$Kairos = "$env:LOCALAPPDATA\Kairos",
  [string]$KairosData = "$env:USERPROFILE\Documents\KairosData"
)
$ErrorActionPreference = 'Stop'
$linkFrom = 20MB
$stats = @{ linked = 0; linkedBytes = 0; copied = 0; copiedBytes = 0; kept = 0 }

function Copy-OrLink([string]$From, [string]$To) {
  if (-not (Test-Path -LiteralPath $From)) { throw "Not found: $From" }
  $root = (Get-Item -LiteralPath $From).FullName
  foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -File -Force) {
    $target = Join-Path $To $file.FullName.Substring($root.Length).TrimStart('\')
    if (Test-Path -LiteralPath $target) {
      if ((Get-Item -LiteralPath $target).Length -eq $file.Length) { $stats.kept++; continue }
      throw "Already there with another size, not replaced: $target"
    }
    if (-not $PSCmdlet.ShouldProcess($target, 'create')) { continue }
    New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
    $sameDisk = (Split-Path -Qualifier $file.FullName) -eq (Split-Path -Qualifier $target)
    if ($file.Length -ge $linkFrom -and $sameDisk) {
      New-Item -ItemType HardLink -Path $target -Target $file.FullName | Out-Null
      $stats.linked++; $stats.linkedBytes += $file.Length
    } else {
      Copy-Item -LiteralPath $file.FullName -Destination $target
      $stats.copied++; $stats.copiedBytes += $file.Length
    }
  }
}

$configName = "strata-$Model.json"
$configFile = Join-Path $Strata "install\$configName"
if (-not (Test-Path -LiteralPath $configFile)) { throw "Strata has no model named $Model ($configFile)" }
$settings = Get-Content -Raw -LiteralPath (Join-Path $Strata 'app-settings.json') | ConvertFrom-Json
$strataData = $settings.data_dir
$config = Get-Content -Raw -LiteralPath $configFile | ConvertFrom-Json

# every folder under <data>\models and <data>\packs that this model's config names
$text = Get-Content -Raw -LiteralPath $configFile
$folders = [regex]::Matches($text, [regex]::Escape(($strataData -replace '\\', '\\')) + '\\\\(models|packs)\\\\([^\\"]+)', 'IgnoreCase') |
  ForEach-Object { "$($_.Groups[1].Value)\$($_.Groups[2].Value)" } | Sort-Object -Unique
if (-not $folders) { throw "The config of $Model names no folder under $strataData" }

Write-Host "Model   $Model"
Write-Host "From    $strataData  and  $Strata"
Write-Host "To      $KairosData  and  $Kairos"
foreach ($folder in $folders) { Copy-OrLink (Join-Path $strataData $folder) (Join-Path $KairosData $folder) }
# The engine packages. When a packaged app (Claude, for example) once started Strata, Windows put what it installed in that
# app's private folder, so a part that is not in the usual place is looked for there too.
$private = @(Get-Item "$env:LOCALAPPDATA\Packages\*\LocalCache\Local\Strata\components" -ErrorAction SilentlyContinue | ForEach-Object FullName)
foreach ($part in 'engine', 'shapes') {
  $from = @(Join-Path $Strata "components\$part") + @($private | ForEach-Object { Join-Path $_ $part }) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($from) { Copy-OrLink $from (Join-Path $Kairos "components\$part") } else { Write-Warning "Strata has no components\$part; Kairos may ask to download an engine" }
}

# the run config, with Kairos's folders in it: every string in the file, however deep
function Convert-Paths($value) {
  if ($value -is [string]) {
    $v = $value -replace ([regex]::Escape("$env:LOCALAPPDATA\Packages\") + '[^\\]+\\LocalCache\\Local\\Strata'), "$env:LOCALAPPDATA\Strata"
    $v = $v -replace [regex]::Escape($strataData), $KairosData
    return ($v -replace [regex]::Escape($Strata), $Kairos)
  }
  if ($value -is [array]) { return , @($value | ForEach-Object { Convert-Paths $_ }) }
  if ($value -is [psobject] -and $value.PSObject.Properties.Name) { foreach ($p in @($value.PSObject.Properties)) { $p.Value = Convert-Paths $p.Value } }
  return $value
}
$config = Convert-Paths $config
$config.cwd = Join-Path $AppDir 'control'
$json = $config | ConvertTo-Json -Depth 20
if ($json -match '\\\\Strata(\\\\|")') { throw "The new config still names a Strata folder; nothing was written:`n$json" }
$named = @($config.args) + @($config.tokenizer, $config.vision.exe, $config.vision.mmproj, $config.vision.model) | Where-Object { $_ -is [string] -and $_ -match '^[A-Za-z]:\\' }

if ($WhatIfPreference) { Write-Host "New config:`n$json" }
if ($PSCmdlet.ShouldProcess("$Kairos\install\$configName", 'write')) {
  foreach ($path in $named) { if (-not (Test-Path -LiteralPath $path)) { throw "The new config names a file that is not there: $path" } }
  New-Item -ItemType Directory -Force (Join-Path $Kairos 'install') | Out-Null
  $utf8 = New-Object Text.UTF8Encoding $false
  [IO.File]::WriteAllText((Join-Path $Kairos "install\$configName"), $json, $utf8)
  $appSettings = Join-Path $Kairos 'app-settings.json'
  if (-not (Test-Path -LiteralPath $appSettings)) {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() / 1000
    [IO.File]::WriteAllText($appSettings, ([ordered]@{ data_dir = $KairosData; data_dir_at = $now; installs = @((Join-Path $Kairos 'install')) } | ConvertTo-Json), $utf8)
  }
}
'{0} big files linked ({1:N1} GB, no extra space), {2} small files copied ({3:N0} MB), {4} already there' -f `
  $stats.linked, ($stats.linkedBytes / 1GB), $stats.copied, ($stats.copiedBytes / 1MB), $stats.kept
if (-not $WhatIfPreference) { Write-Host "Kairos is ready to use $Model." }
