<#
.SYNOPSIS
  Builds the Strata engine with Kairos's patches (patches\strata-0.2.33) and packs it as an engine of its own for Kairos.

.DESCRIPTION
  Takes Strata (MIT) at the pinned commit, applies the patches, builds strata.exe for this PC's card, and packs it together with the picture reader and the
  NVIDIA libraries of the engine that Kairos already has. With -Install the package goes beside that engine, which stays: Kairos starts the newest one, and
  deleting the new folder goes back. The tools are the ones of scripts\build-engine.ps1 (docs\BUILD.md). About 15 minutes.

  Run it from a normal terminal (see prepare-model.ps1 for why).
#>
[CmdletBinding()]
param(
  [string]$SourceDir = (Join-Path $env:USERPROFILE 'Documents\strata-gtx16'),
  [string]$Commit = '4f07a6b1821ddb9f367ed113d68341d7761b1ceb',
  [string]$BaseVersion = '0.1.83',
  [string]$CudaRoot = 'C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v13.2',
  [string]$CudaArch = '75',
  [string]$Kairos = "$env:LOCALAPPDATA\Kairos",
  [string]$AppDir = "$env:USERPROFILE\Documents\Kairos-App",
  [switch]$SkipBuild,
  [switch]$Install
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$version = "$BaseVersion.2"                     # newer than the engine it is made from (and .1, the build without Kairos's kernels), older than Strata's next one
$engines = Join-Path $Kairos 'components\shapes\q4_lite\engine'
$official = Join-Path $engines "$BaseVersion-windows-x86_64-cuda-cuda13"
$python = Join-Path $AppDir 'control\python\python.exe'
$cmake = (Get-Command cmake -ErrorAction SilentlyContinue).Source
if (-not $cmake) { $cmake = 'C:\Program Files\CMake\bin\cmake.exe' }
foreach ($path in $official, $python, $cmake, (Join-Path $CudaRoot 'bin\nvcc.exe')) { if (-not (Test-Path -LiteralPath $path)) { throw "Not found: $path" } }
function Invoke-Step([string]$What, [scriptblock]$Run) { Write-Host "== $What"; & $Run; if ($LASTEXITCODE) { throw "$What failed (exit $LASTEXITCODE)" } }

$built = Join-Path $SourceDir 'build-gtx16\Release\strata.exe'
if (-not $SkipBuild) {
  if (-not (Test-Path (Join-Path $SourceDir '.git'))) { Invoke-Step 'Get the source' { git clone --no-checkout --filter=blob:none https://github.com/Niko1221/Strata.git $SourceDir } }
  Invoke-Step 'The pinned commit' { git -C $SourceDir fetch --depth 1 origin $Commit; git -C $SourceDir checkout --force --detach $Commit }
  Invoke-Step 'Clean the engine folder' { git -C $SourceDir clean -fdq engine }
  foreach ($patch in Get-ChildItem (Join-Path $repo 'patches\strata-0.2.33') -Filter *.diff | Sort-Object Name) { Invoke-Step "Patch $($patch.Name)" { git -C $SourceDir apply $patch.FullName } }
  $cuda = $CudaRoot.Replace('\', '/')
  Invoke-Step 'Configure' { & $cmake -S (Join-Path $SourceDir 'engine') -B (Join-Path $SourceDir 'build-gtx16') -G 'Visual Studio 17 2022' -A x64 -T "cuda=$cuda" -DSTRATA_ENABLE_CUDA=ON "-DCMAKE_CUDA_ARCHITECTURES=$CudaArch" -DSTRATA_GEOMETRY=q4_lite -DSTRATA_BUILD_TESTS=OFF "-DCUDAToolkit_ROOT=$cuda" }
  Invoke-Step 'Build' { & $cmake --build (Join-Path $SourceDir 'build-gtx16') --config Release --target strata --parallel 8 }
}
if (-not (Test-Path -LiteralPath $built)) { throw "Not built: $built" }

$stage = Join-Path $SourceDir 'stage-gtx16'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory $stage | Out-Null
Copy-Item (Join-Path $official '*') $stage -Recurse -Exclude 'engine-component.json', 'strata.exe'
Copy-Item $built $stage
$record = Get-Content -Raw (Join-Path $stage 'BUILD.json') | ConvertFrom-Json
$record.version = $version; $record.source = 'Kairos scripts/build-fast-engine.ps1: Strata with pull requests 8738 and 9974 and Kairos''s prompt kernels'; $record.commit = $Commit.Substring(0, 12); $record.archs = @([int]$CudaArch)
[IO.File]::WriteAllText((Join-Path $stage 'BUILD.json'), ($record | ConvertTo-Json -Depth 6))

$out = if ($Install) { $engines } else { Join-Path $SourceDir 'package-gtx16' }
New-Item -ItemType Directory -Force $out | Out-Null
$env:PYTHONUTF8 = '1'
$env:PYTHONPATH = Join-Path $SourceDir 'terminal'
Invoke-Step "Pack into $out" { & $python -B (Join-Path $SourceDir 'tools\packaging\package_engine.py') --src $stage --backend cuda --version $version --platform windows-x86_64 --out $out --arch "sm_$CudaArch" --min-driver nvidia=580.65 --variant gtx16 --shape q4_lite --tree --build-id "kairos-$($Commit.Substring(0, 12))" --notes 'Built by Kairos: Strata with pull requests 8738 and 9974 and Kairos''s prompt kernels. Not signed by Strata.' }
Get-ChildItem $out | Select-Object Name, LastWriteTime | Format-Table -AutoSize
