<#
.SYNOPSIS
  Builds the Strata engine for the Qwen4 q4_lite model shape from source, on Windows with an NVIDIA card.

.DESCRIPTION
  Clones Strata (MIT, https://github.com/Niko1221/Strata) at a pinned commit, then builds strata.exe with
  -DSTRATA_GEOMETRY=q4_lite, the program Strata's own Qwen4 package runs. Test programs are not built.

  Needs: Visual Studio 2022 Build Tools with the C++ workload (2019 is too old: the sources are C++20),
  CUDA Toolkit 13.0-13.2, CMake 3.28 or newer, Git.

.EXAMPLE
  .\scripts\build-engine.ps1
  .\scripts\build-engine.ps1 -CudaArch 86 -SourceDir D:\src\strata
#>
param(
  [string]$SourceDir = (Join-Path $env:USERPROFILE "Documents\strata-upstream"),
  [string]$Commit    = "68d642db54d4e41054f74ff09d9d173dbcaa446d",
  [string]$CudaRoot  = "C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v13.2",
  [string]$CudaArch  = "75",          # 75 = GTX 16xx / RTX 20xx. Use nvidia-smi --query-gpu=compute_cap to check yours.
  [string]$BuildDir  = "build-q4shape",
  [int]$Jobs         = 8,
  [switch]$WithVision                 # also build strata-vision.exe, the picture reader (terminal/tools/vision)
)
$ErrorActionPreference = "Stop"

function Find-Tool($name, $fallback) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  if ($fallback -and (Test-Path $fallback)) { return $fallback }
  throw "$name not found. Install it first (see docs/BUILD.md)."
}

$cmake = Find-Tool "cmake" "C:\Program Files\CMake\bin\cmake.exe"
$git   = Find-Tool "git" $null
if (-not (Test-Path (Join-Path $CudaRoot "bin\nvcc.exe"))) { throw "CUDA not found at $CudaRoot" }
$vcvars = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path $vcvars)) { throw "Visual Studio 2022 Build Tools (C++ workload) not found." }

# 1. Source at the pinned commit
if (-not (Test-Path (Join-Path $SourceDir ".git"))) {
  & $git clone https://github.com/Niko1221/Strata.git $SourceDir
}
& $git -C $SourceDir fetch --depth 1 origin $Commit
& $git -C $SourceDir checkout --detach $Commit
Write-Host "Source: $SourceDir at $Commit"

# 2. Configure. -T cuda=... is required: without it MSBuild reports "The CUDA Toolkit directory '' does not exist".
$cudaFwd = $CudaRoot.Replace("\", "/")
& $cmake -S (Join-Path $SourceDir "engine") -B (Join-Path $SourceDir $BuildDir) `
  -G "Visual Studio 17 2022" -A x64 -T "cuda=$cudaFwd" `
  -DSTRATA_ENABLE_CUDA=ON "-DCMAKE_CUDA_ARCHITECTURES=$CudaArch" `
  -DSTRATA_GEOMETRY=q4_lite -DSTRATA_BUILD_TESTS=OFF "-DCUDAToolkit_ROOT=$cudaFwd"
# Every -D argument that holds a variable is quoted as a whole: PowerShell does not expand $vars in a bare
# argument that starts with "-D", so CMake would receive the literal text "$CudaArch".
if ($LASTEXITCODE) { throw "CMake configure failed" }

# 3. Build only the engine program
& $cmake --build (Join-Path $SourceDir $BuildDir) --config Release --target strata --parallel $Jobs
if ($LASTEXITCODE) { throw "Build failed" }

# 4. Check it. cuBLAS ships in CUDA's bin\x64 folder, which the installer does not put on PATH.
$exe = Join-Path $SourceDir "$BuildDir\Release\strata.exe"
$env:PATH = (Join-Path $CudaRoot "bin\x64") + ";" + $env:PATH
$geometry = (& $exe --geometry 2>&1 | Out-String).Trim()
if ($geometry -ne "q4_lite") { throw "strata.exe --geometry said '$geometry', expected q4_lite" }
Write-Host "Built $exe (geometry $geometry)"

# 5. Optional: the picture reader, built for the same card
if ($WithVision) {
  $vdir = Join-Path $SourceDir "build-vision"
  & $cmake -S (Join-Path $SourceDir "terminal\tools\vision") -B $vdir `
    -G "Visual Studio 17 2022" -A x64 -T "cuda=$cudaFwd" `
    -DSTRATA_VISION_CUDA=ON -DSTRATA_PORTABLE=ON "-DCMAKE_CUDA_ARCHITECTURES=$CudaArch-real;$CudaArch-virtual" "-DCUDAToolkit_ROOT=$cudaFwd"
  if ($LASTEXITCODE) { throw "Vision configure failed" }
  & $cmake --build $vdir --config Release --target strata-vision --parallel 4
  if ($LASTEXITCODE) { throw "Vision build failed" }
  $vexe = Join-Path $vdir "bin\Release\strata-vision.exe"
  if (-not (Test-Path $vexe)) { throw "The vision build made no $vexe" }
  Write-Host "Built $vexe"
}
