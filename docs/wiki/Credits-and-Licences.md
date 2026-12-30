# Credits and licences

## Kairos

Kairos is released under the **MIT License**. See [`LICENSE`](https://github.com/Bhairav-Dev/kairos/blob/main/LICENSE).

## Strata

Kairos is based on ideas and code from [Strata](https://github.com/Niko1221/Strata), an MIT-licensed local AI desktop app by
Niko1221 and the Strata contributors (Copyright (c) 2026 Niko1221 and the Strata contributors). Code copied or adapted from Strata
keeps its copyright notice and MIT permission notice. Thank you to the Strata authors for releasing their work openly.

Kairos is an independent project. It is not affiliated with, endorsed by, or a product of Niko1221 or the Strata project.
See [`NOTICE.md`](https://github.com/Bhairav-Dev/kairos/blob/main/NOTICE.md).

The engine patches Kairos can build in (`patches/`) are two open pull requests on Strata, unchanged: #9974 by x7ai-Lab and #8738 by
lucasezer and ibbobud; and Kairos's own prompt kernels (`kairos-1-fast-read-gtx16.diff`, MIT), whose weight decoding follows ggml's
reference dequantizers (MIT).

## Parts Kairos uses

| Part | Licence | Notes |
|---|---|---|
| DeepSeek Harness (the agent loop) | MIT | Copied from an installed Strata at build time; not in the repository. |
| Strata Control and the Strata engine | MIT | `terminal/` is Strata's, upstream v0.2.33. |
| Tauri 2 | MIT / Apache-2.0 | The desktop shell. |
| node-pty, xterm.js | MIT | The side panel's terminals. |
| ffmpeg | LGPL/GPL, depending on the build | Not shipped. You install it; Kairos finds it on the PATH. |

## Voice (downloaded on first use, not in the repository)

| Part | Licence |
|---|---|
| sherpa-onnx 2.0.4 (Xiaomi Corporation and the k2-fsa contributors), with ONNX Runtime (Microsoft, MIT) | Apache-2.0 |
| Silero VAD (Silero Team) | MIT |
| NVIDIA Parakeet TDT 0.6B v3, int8 ONNX export | CC BY 4.0 |
| Kokoro 82M v1.0 (hexgrad), sherpa-onnx export; the voices' names are Kokoro's | Apache-2.0 |

Kairos's own code turns text into Kokoro's sounds, so no GPL phonemizer (espeak-ng) is used. The voice's "is it for me?" rules were
written for Kairos after reading [Freefall](https://github.com/walidboulanouar/freefall) (MIT); no code was copied from it.
Full details: [`notices/VOICE-MODELS.txt`](https://github.com/Bhairav-Dev/kairos/blob/main/notices/VOICE-MODELS.txt).

## Models

Model weights are never part of the repository. Each model has its own licence: check it before use or redistribution.
Qwen4-35B-A3B, the model Kairos was tested with, is Apache-2.0 (Qwen team, Alibaba Cloud). The other notices in
[`notices/`](https://github.com/Bhairav-Dev/kairos/tree/main/notices) cover small files and drafter code and weights that Strata's
engine includes or downloads.
