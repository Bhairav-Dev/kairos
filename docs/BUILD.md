# Building the engine from source (Windows, NVIDIA)

Kairos starts from Strata's MIT-licensed source. This page records how the Strata engine for the
Qwen4-35B-A3B model was built and tested on a consumer laptop.

## Tested machine

| Part | Value |
|---|---|
| GPU | GeForce GTX 1660 Ti, 6 GB, compute capability 7.5, driver 610.62 |
| CPU / RAM | Ryzen 7 4800H, 63 GB |
| OS | Windows 11 |
| Source | Strata commit `68d642db54d4e41054f74ff09d9d173dbcaa446d` (2026-12-12), engine version 0.1.79 |

## Toolchain

- Visual Studio 2022 Build Tools with the C++ workload. Visual Studio 2019 is too old (the sources are C++20).
- CUDA Toolkit 13.2 (13.0 to 13.2 work with Visual Studio 2022). An older 11.x install can stay beside it.
- CMake 3.28 or newer (tested with 4.4.4) and Git.

With winget:

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --exact --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install --id Nvidia.CUDA --version 13.2 --exact
winget install --id Kitware.CMake --exact
```

## Build

```powershell
.\scripts\build-engine.ps1
```

The script clones Strata at the pinned commit and builds `strata.exe` with `-DSTRATA_GEOMETRY=q4_lite`.
On the tested laptop the configure step took about 70 s and the build about 15 minutes.

Add `-WithVision` to also build the picture reader, `strata-vision.exe` (from `terminal/tools/vision`, a few minutes).

Checked end to end on 2026-12-13: from a fresh clone of the `staging` branch and an empty source folder,
`scripts\build-engine.ps1 -WithVision` cloned Strata at the pinned commit and built both `strata.exe`
(geometry q4_lite) and `strata-vision.exe` without manual steps.

## Things that went wrong, and the fix

| Symptom | Cause | Fix |
|---|---|---|
| `The CUDA Toolkit directory '' does not exist` during configure | The Visual Studio generator does not find CUDA by itself | Pass `-T "cuda=<CUDA folder>"` |
| `strata.exe` exits at once with code -1073741515 | `cublas64_13.dll` is not found | Add `<CUDA folder>\bin\x64` to `PATH` (CUDA 13 puts its DLLs there, not in `bin`) |
| `strata-q4-lite: unknown option --pack` | Wrong program. `strata-q4-lite.exe` (engine/src/q4lite) hosts `.strata` files | Qwen4 GGUF packs run on `strata.exe` built with `-DSTRATA_GEOMETRY=q4_lite` |
| Some test programs fail to compile (for example `tests/core/nv8211_rule_test.cpp`, `tests/core/flag_order_test.cu`) | Test code that does not build with MSVC 19.44 / CUDA 13.2 | Not needed for the engine: build with `-DSTRATA_BUILD_TESTS=OFF`. Still to investigate. |

## First test (2026-12-13)

The engine was served by Strata's own server script (control 0.1.78) with the model files a Strata desktop
install had already downloaded: GSQ-RCO-IQ2_S main weights, the Q6_K_XL n-gram shard and the expert profile.
Settings: context 32K (not the usual 128K), int8 KV cache, `--spec 2`, vision off.

| Prompt | Prompt speed | Generation speed | Total |
|---|---|---|---|
| Two-sentence explanation | 44.9 tok/s | 39.1 tok/s (229 tokens) | 7.1 s |
| Python function | 41.6 tok/s | 41.7 tok/s (1,200 tokens, hit the limit) | 30.0 s |

Model load took about 2 minutes. While serving: about 4.7 of 6 GB VRAM in use and about 9 GB RAM left free.

## Second test: vision and the full context (2026-12-13)

Same engine, now with the picture reader built from the same source (`terminal/tools/vision`, run on the CPU as the
Strata desktop app does on cards under 24 GB) and the full 131,072-token context.

**Vision.** [`tests/make-test-image.ps1`](../tests/make-test-image.ps1) draws a red circle (left), a blue 150×120
rectangle (right) and the text "KAIROS 42". The model was asked to describe it without being told what it shows.

| Result | Detail |
|---|---|
| Correct | Red circle upper left, blue shape upper right, text read exactly as "KAIROS 42", white background |
| Wrong | Called the 150×120 rectangle a square |
| Speed | 16.7 s total; 235 prompt tokens at 48.9 tok/s, 284 generated at 32.1 tok/s |

**Long context.** [`tests/long-context-test.ps1`](../tests/long-context-test.ps1) builds a shipping log of 1,400
lines with one hidden line ("the secret code for the Kairos vault is 7381-ALPHA") at 60% depth, then asks for
the code and the entry number.

| Result | Detail |
|---|---|
| Answer | "The code is 7381-ALPHA, found in log entry 840b." Both correct |
| Prompt | 40,062 tokens read in 8.1 minutes (82 tok/s) |
| Reply | 103 tokens at 28.9 tok/s |

The whole 128K context was allocated and the engine started with it, but the longest prompt actually tested is
40K tokens. At about 82 tok/s, a prompt filling the full 128K would take roughly 25 minutes to read.

Not tested yet: a prompt near the full 128K, and use through the Strata desktop app.
