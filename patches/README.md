# Changes to the Strata engine that Kairos can build in

Both are open pull requests on [Strata](https://github.com/Niko1221/Strata) (MIT), unchanged here. They make a GTX 16 card read faster; on a card with
tensor cores the first one does nothing. `scripts/build-fast-engine.ps1` builds them in. Drop a patch when a Strata release has it.

| File | From | What it does |
|---|---|---|
| `9974-dense-dp4a-gtx16.diff` | [x7ai-Lab, #9974](https://github.com/Niko1221/Strata/pull/9974) | The dense layers of a prompt use the card's 8-bit instruction instead of slow 16-bit sums |
| `8738-int8-iquant-downs.diff` | [lucasezer and ibbobud, #8738](https://github.com/Niko1221/Strata/pull/8738) | The experts of IQ2 and IQ3 files use the 8-bit kernels too |

Measured on 2026-12-17 on a GTX 1660 Ti laptop (6 GB, 80 W), Qwen4-35B-A3B GSQ-RCO-IQ2_S, reading in tokens a second:

| Text | Engine 0.1.83 | With 9974 | With both |
|---|---|---|---|
| 1,000 tokens | 82 | 100 | 197 |
| 4,000 tokens | 80 | 94 | 180 |
| 12,000 tokens | 74 | 90 | 170 |
