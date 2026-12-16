# Kairos roadmap

What the owner asked for (2026-12-15), in order, with what was found out about each. "Reported" numbers are the projects'
own unless marked; nothing here has been tested in Kairos yet unless it says so.

## 1. Browser and desktop control, with secrets the agent can use but never sees

Example jobs: set up a Hetzner server, configure a Cloudflare firewall.

**What exists.** The bundled Playwright MCP (harness, `@playwright/mcp`) drives Chrome or Edge, can attach to the person's own
signed-in browser (`--extension`) and has a `--secrets` file option. It is opt-in in Settings > Tools. There is no Windows desktop control.

**Design.**
- **Vault:** secrets live in Windows Credential Manager, entered by the person in a Kairos window, never in a chat. There is no
  command that reads one back.
- **References only:** the model sees names, such as `{{secret:hetzner}}`. Kairos's own process puts the value in at the last
  moment, after the model is done, and only where that secret is allowed (a list of sites or programs per secret).
- **Scrubbing:** everything that comes back (pages, command output, errors, logs, screenshots of fields, the saved chat) is
  checked for the value and for its common encodings before the model or the disk sees it.
- **Limits that hold:** the local model already means nothing is sent to an AI company. A vault stops a key from leaking; it does
  not stop a web page from tricking the agent into misusing a key it is allowed to use. So: approval for every use at first,
  narrow keys (a Cloudflare token for one zone, not the global key), and spending or deleting always asks.
- **APIs before clicking:** Hetzner and Cloudflare both have full APIs. A small tool per service is faster, checkable, and
  can show a plan before it changes anything. The browser is for sites without one; the desktop for programs without either.

Order: vault and references, then service tools (Hetzner, Cloudflare), then the browser with the vault, then the desktop.
Existing brokers to compare before building: mcp-warden, Passman (MIT), fnox, playwright-secure-mcp. Windows support unchecked.

## 2. Memory for years

**Today** (`server/cognitive-memory.mjs`): on, but modest. It saves only when the model calls `memory_remember`, or after
phrases like "from now on"; 500 items per folder; recall only at a chat's first turn; matching by hashed words, so a
paraphrase is easily missed. No screen shows it. Old chats are not searchable by the agent.

| | Option | What it is |
|---|---|---|
| Simplest | **Every chat, searchable** | Keep every transcript forever and index it in the SQLite that is already there; turn on the harness's own session search; dates on everything. No new software. |
| Ready-made | [MemPalace](https://github.com/MemPalace/mempalace) (MIT) | Stores conversations word for word, needs no model to write. A [Windows regression](https://github.com/MemPalace/mempalace/issues/3167) is open in 3.12.0. Fallback: [basic-memory](https://github.com/basicmachines-co/basic-memory), Markdown files you can edit in Vim (AGPL-3.0). |
| Luxury | [Hindsight](https://github.com/hindsightai/hindsight) (MIT) | Facts with the date they happened and the date learned, linked to their source; merges and corrects over time. Native Windows, 1.5 to 2 GB RAM; its writing shares the one local model. |

**Plan:** the simplest first, because raw transcripts can feed either of the others later. Research agrees:
[LongMemEval](https://arxiv.org/html/2410.10813) found that replacing raw text with summaries generally hurt, and that search
that knows dates raised recall. Then a real local embedding model, then a Memory screen (see, correct, forget), then backups.

**First:** Strata deletes chats seven days after they are archived (`src/lib/store.ts`). Kairos must never do that.

## 3. Artifacts and a dashboard the agent builds

- A file the agent writes opens in the preview panel. The `present` tool, which the agent is told to use, is not connected to
  it. Connecting it is the first step.
- Missing next to Claude's artifacts: a library across chats, versions, editing in the panel, storage inside a page.
- **Dashboard:** no such thing exists. Plan: a Dashboard screen that shows an agent-owned page from the data folder, and a tool
  for the agent to update it (the memory tool is a ready pattern), refreshed by Strata's scheduled tasks.

## 4. Better at 3D, games, web and UI: tools first, then training

Qwen4-35B-A3B can be trained (Apache-2.0, full weights published). Not on a 6 GB card; on a rented one.

Reported before and after, for models of similar size:

| Skill | Model | Before | After |
|---|---|---|---|
| Blender scenes | Qwen3.8-27B | 53.0 | 70.1 |
| Three.js scenes | Qwen3.8-27B | 51.6 | 57.6 |
| Web pages | Qwen3.6-35B-A3B | 48.8 | 56.9 |
| Small games | Qwen3.6-35B-A3B | 68.8 | 75.3 |
| Coding agent | Qwen3-Coder-30B-A3B | 51.6 | 61.7 |
| Secure code (CWEval) | QwQ-32B | 48.2 | 62.2 |

Sources: [3D](https://arxiv.org/html/2611.28783), [web and games](https://arxiv.org/html/2611.05151),
[coding](https://arxiv.org/html/2606.16038), [security](https://arxiv.org/abs/2604.03587). Training can also make a model worse:
[an independent test](https://arxiv.org/html/2501.08200) found one security tuning halved its working code.

- **Free and first:** let it run its work, read the error and try again. One model went from
  [53.5% to 92.7% of Blender scripts running](https://arxiv.org/html/2606.01057) with no training. Kairos's model can also look at its own render.
- **The engine cannot load a LoRA.** A trained model has to be merged and converted to a standard format the engine accepts. The current 2-bit format cannot be made at home.
- **Cost:** a first small run is about $2 of rented GPU by the researcher's arithmetic, before mistakes; serious ones reported $1,000 to $2,000.
- **Path:** write 40 to 50 fixed tasks and score today's model; add the retry loop and a skill, score again; practise on a small
  model; then one LoRA, kept only if it beats the second score.

## 5. Image creation

The engine can run Qwen-Image-2.1-Turbo on this card by parking the chat model (about 10 GB of downloads, `docs/IMAGES.md`
upstream). **Its licence is research-only, so not for a shop.** Find a model whose licence allows commercial use first.

## Models (decided 2026-12-15)

- **Everyday:** Qwen4-35B-A3B, the only open Qwen 4 model so far (Qwen4-Max is online only). Try its IQ3_XXS size (15.5 GB, 2.1 GB
  more than today's IQ2_S): its makers report the full model's average score, against 95.3% for IQ2_S.
- **Being compared:** the same model at UD-Q6_K_XL, the closest to the original that fits this machine (97.83% same top choice as the
  full-precision model, by its maker's figures). Prepared, not run yet. It wants about 45 GB of free memory.
- **Heavy jobs:** Qwen3.8-Flash-Next Q2_0 (125B, 6B active), already downloaded on this machine. Slower; needs about 44 GB of
  free memory. The owner has tested it and wants it kept as an option. Licence: fine for a shop, but selling an AI assistant
  with it inside needs Qwen's permission.
- **Passed on:** Ornith-1.5-35B-A3B. When a bigger open Qwen 4 appears, compare it here first.

## Also found switched off

Local speech-to-text (SenseVoice), shells that stay open between steps, a second model that reviews each risky tool call,
Word/Excel/PowerPoint skills, agent teams (conflicts with Strata's helpers).
