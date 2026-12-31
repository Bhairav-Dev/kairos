# Changes to the Strata engine that Kairos can build in

Three patches on [Strata](https://github.com/Niko1221/Strata) (MIT). The first two are open pull requests on Strata, unchanged here; the
third is Kairos's own. They make a GTX 16 card read prompts faster; a card with tensor cores runs as before. `scripts/build-fast-engine.ps1`
builds them in, in this order. Drop a patch when a Strata release has it.

| File | From | What it does |
|---|---|---|
| `8738-int8-iquant-downs.diff` | [lucasezer and ibbobud, #8738](https://github.com/Niko1221/Strata/pull/8738) | The experts of IQ2 and IQ3 files use the 8-bit kernels too |
| `9974-dense-dp4a-gtx16.diff` | [x7ai-Lab, #9974](https://github.com/Niko1221/Strata/pull/9974) | The dense layers of a prompt use the card's 8-bit instruction instead of slow 16-bit sums |
| `kairos-1-fast-read-gtx16.diff` | Kairos | Two new prompt kernels for cards without tensor cores, below |

## `kairos-1-fast-read-gtx16.diff`

Measured with the engine's prompt timing (`STRATA_PREFILL_TIMING=1`) on the GTX 1660 Ti, a 9,758-token prompt took 52 s, and most of it
was not the experts or the PCIe link (0.03 s waiting for copies) but the model's fixed layers:

- **Dense layers (`src/prefill/dense_q8.cuh`).** Qwen4's biggest dense weights (`attn_qkv`, `attn_gate`, `attn_output`) are IQ4_XS, which
  #9974's kernel does not take, so they ran as FP16 through cuBLAS at about 0.6 trillion operations a second. The new path turns the
  GGUF blocks (Q8_0, Q4_K, Q5_K, Q6_K, IQ4_XS, decoded as ggml's reference dequantizers do) into int8 codes with their scales, then runs
  one int8 GEMM with 128x128 tiles and 8x8 outputs a thread. On one layer at 1,024 tokens: IQ4_XS `attn_qkv` 60.3 to 4.5 ms, Q4_K
  11.6 to 5.1 ms, Q5_K 7.5 to 2.8 ms. `STRATA_PREFILL_DENSE_Q8=0` turns it off.
- **Prompt attention (`qsa_prompt_attn.cu`, `prompt_attn_f32_kernel`).** The Turing kernel (v1) uses `mma.m16n8k8`, which GTX 16 cards
  run on their FP16 units, pads 8 heads to 16 rows and splits q and p into two halves for accuracy: four MMAs for each useful one.
  The new kernel does q.k and p.v as plain FP32 multiply-adds on the int8 K/V codes, with the next 32 cells loaded while the current
  ones are computed. 12.5 s to 2.2 s for the 9,758-token prompt. Against v1 on real prompts (`STRATA_PA_F32_CHECK=N` prints it) the
  largest difference was 1e-4 against outputs of 5 to 51. `STRATA_PA_F32=0` keeps v1.

Measured on 2026-12-30 on the same laptop, Qwen4-35B-A3B GSQ-RCO-IQ2_S, 128K context, drafting on, everything else closed, two runs each,
alternated with [RustingStrata](https://github.com/RustingStudio/RustingStrata) 1.9.1 on the same model files (the same IQ2_S file and
n-gram table):

| Tokens a second | Before (8738 + 9974) | With all three | RustingStrata 1.9.1 |
|---|---|---|---|
| Reading 3,250 tokens | 206 | 567-569 | 522-525 |
| Reading 9,760 tokens | 200 | 577-579 | 522-523 |
| Writing (four jobs) | 61 | 59-60 | 30 |

Writing does not use these kernels; its runs move by a few tokens a second with the card's heat. Quality, the same 31 questions with known
answers (facts buried in 1,500 to 9,000 words, sums, code that is run, tool calls) on the same engine with the new kernels on and off: 29
of 31 both times, the same two missed.

Earlier, on 2026-12-17, the first two patches against the engine without them:

| Text | Engine 0.1.83 | With 9974 | With both |
|---|---|---|---|
| 1,000 tokens | 82 | 100 | 197 |
| 4,000 tokens | 80 | 94 | 180 |
| 12,000 tokens | 74 | 90 | 170 |
