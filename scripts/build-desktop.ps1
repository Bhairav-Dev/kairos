<#
Builds the Kairos desktop app (Kairos.exe) and puts a ready-to-run copy in -OutDir.

The app needs three runtime parts that are not in the repository: Node, the DeepSeek harness (MIT) and Strata Control
(MIT). They are copied from an installed Strata desktop app (-StrataApp); nothing there is changed.

  powershell -File scripts\build-desktop.ps1 [-OutDir <folder>] [-Shortcut]
#>
param(
  [string]$StrataApp = "$env:LOCALAPPDATA\Programs\Strata",
  [string]$OutDir = "$env:USERPROFILE\Documents\Kairos-App",
  [switch]$Shortcut
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$desktop = Join-Path $repo 'app\desktop'
$hostDir = Join-Path $repo 'app\host'
$resources = Join-Path $desktop 'src-tauri\resources'
$cargo = Join-Path $env:USERPROFILE '.cargo\bin'
if ((Test-Path $cargo) -and ($env:PATH -notlike "*$cargo*")) { $env:PATH = "$cargo;$env:PATH" }

function Invoke-Step([string]$What, [scriptblock]$Run) {
  Write-Host "== $What"
  & $Run
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}
function Copy-Tree([string]$From, [string]$To) {
  if (-not (Test-Path $From)) { throw "Not found: $From" }
  robocopy $From $To /E /NFL /NDL /NJH /NJS /NP /MT:16 /XD __pycache__ | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying $From failed (robocopy $LASTEXITCODE)" }
  $global:LASTEXITCODE = 0
}

Write-Host '== Runtime parts'
foreach ($part in 'node', 'harness', 'control') { Copy-Tree (Join-Path $StrataApp $part) (Join-Path $resources $part) }

# The engine tools run from this repository's terminal\ (upstream v0.2.33 (4f07a6b), Control 0.1.83); the installed Strata only gives the
# Python interpreter and its packages, which must be the ones that source was locked to.
Write-Host '== Engine tools from terminal\'
$terminal = Join-Path $repo 'terminal'
$control = Join-Path $resources 'control'
$lock = 'a48740d9359c4af75023d317aaff4f27c3a72ee027d7d16cc043aea0f23b33d9'
$bundle = Get-Content -Raw (Join-Path $control 'BUNDLE.json') | ConvertFrom-Json
if ($bundle.lock.sha256 -ne $lock) { throw "The installed Strata carries other Python packages (lock $($bundle.lock.sha256)) than terminal\ needs ($lock). Update terminal\ and this check together." }
foreach ($dir in 'strata_cli', 'strata_control', 'serve') {
  robocopy (Join-Path $terminal $dir) (Join-Path $control $dir) /MIR /NFL /NDL /NJH /NJS /NP /XD __pycache__ | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying terminal\$dir failed (robocopy $LASTEXITCODE)" }
}
foreach ($file in Get-ChildItem $control -Recurse -File | Where-Object { $_.FullName -notmatch '\\(python|strata_cli|strata_control|serve|__pycache__)\\' }) {
  $ours = Join-Path $terminal $file.FullName.Substring($control.Length + 1)
  if (Test-Path -LiteralPath $ours) { Copy-Item -LiteralPath $ours -Destination $file.FullName -Force }
}
$bundle.version = '0.1.83'
[IO.File]::WriteAllText((Join-Path $control 'BUNDLE.json'), ($bundle | ConvertTo-Json -Depth 12))
[IO.File]::WriteAllText((Join-Path $control 'VERSION'), "0.1.83`n")
[IO.File]::WriteAllText((Join-Path $control 'COMMIT'), "4f07a6b1821ddb9f367ed113d68341d7761b1ceb`n")
$global:LASTEXITCODE = 0

Push-Location $hostDir
try {
  if (-not (Test-Path node_modules)) { Invoke-Step 'Interface packages' { npm ci --no-audit --no-fund } }
  Invoke-Step 'Interface' { npm run build }
} finally { Pop-Location }
Push-Location $desktop
try {
  if (-not (Test-Path node_modules)) { Invoke-Step 'Tauri CLI' { npm ci --no-audit --no-fund } }
  Invoke-Step 'Kairos.exe' { npx tauri build --no-bundle }
} finally { Pop-Location }

Write-Host "== Copy to $OutDir"
$release = Join-Path $desktop 'src-tauri\target\release'
if (Get-Process Kairos -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$OutDir\*" }) { throw "Kairos is running from $OutDir. Close it and run this again." }
New-Item -ItemType Directory -Force $OutDir | Out-Null
Copy-Item (Join-Path $release 'Kairos.exe') $OutDir -Force
foreach ($part in 'node', 'harness', 'control') { Copy-Tree (Join-Path $resources $part) (Join-Path $OutDir $part) }
foreach ($part in 'dist', 'server', 'cli') {
  $to = Join-Path $OutDir "host\$part"
  robocopy (Join-Path $hostDir $part) $to /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying host\$part failed (robocopy $LASTEXITCODE)" }
}
Copy-Tree (Join-Path $desktop 'bin') (Join-Path $OutDir 'bin')
Copy-Item (Join-Path $hostDir 'package.json') (Join-Path $OutDir 'host') -Force
Copy-Item (Join-Path $repo 'LICENSE'), (Join-Path $repo 'NOTICE.md') $OutDir -Force

if ($Shortcut) { & (Join-Path $PSScriptRoot 'add-shortcuts.ps1') -AppDir $OutDir }
$global:LASTEXITCODE = 0
Write-Host "Done: $(Join-Path $OutDir 'Kairos.exe')"
