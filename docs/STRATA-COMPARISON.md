# Kairos vs Strata desktop: feature comparison

Compared 2026-12-14. Strata = the desktop app source at upstream commit `68d642d`
(`app/host` React UI + Node host, `app/desktop` Tauri shell), harness pin
`deepseek-harness 0.2.1-alpha.3`. Kairos = the `dev` branch after PR #9.
Strata file references are relative to `strata-upstream/app/host/`.

**Key:** ✅ has it · ◐ partial · — missing. **Plan:** *Borrow* = take Strata's version ·
*Keep* = Kairos's own is the one to keep · *Later* = not now · *Skip* = not needed.

## The short version

| Area | Strata | Kairos today |
|---|---|---|
| Screens | 7 (Chat, Models, Monitor, Serving, Tasks, Skills, Settings) + setup | 1 window, 3 panes |
| Slash commands | 18 | 0 |
| Keyboard shortcuts | ~25, rebindable | 1 (Ctrl+Enter runs) |
| Agent tools | shell, files (read/edit/write), find, jobs, web, browser, subagents, plans, goals, todo, ask-user, memory, MCP, skills | list_dir, read_file, write_file |
| Conversations | many sessions, workspaces, search, branch, retry, rewind, export | one run at a time, no follow-up |
| Previews | HTML, PDF, image, code (highlighted), CSV table, Markdown, video, GIF, math | text, image, HTML |
| Settings | 6 panels, ~45 options | 3 options |
| Model management | download, import, tune, presets, GPU roles, monitor, serving | none (engine started by script) |

Everything in Strata is MIT (Strata, and DeepSeek's `deepseek-harness`), so we can take it with credit.

## 1. Screens and layout

| Feature | Strata | Kairos | Plan |
|---|---|---|---|
| Chat screen (default) | ✅ `src/screens/Chat.tsx` | ◐ run timeline only | Borrow |
| Sidebar: chats, search, workspaces, pin, rename, move, delete | ✅ `src/app/Sidebar.tsx` | — | Borrow |
| Collapsed rail with numbered recent chats | ✅ `Sidebar.tsx:130,225-264` | — | Borrow |
| Models screen (pick, download, import, tune) | ✅ `ModelRun.tsx`, `NativeModels.tsx` | — | Borrow |
| Monitor screen (tok/s, GPU, VRAM, RAM, temps, cost) | ✅ `src/screens/Monitor.tsx` | ◐ green dot from `/health` | Borrow |
| Serving screen (API key, LAN address, Cloudflare tunnel, request log) | ✅ `src/screens/Serving.tsx` | — | Later |
| Tasks screen (scheduled runs) | ✅ `src/screens/Tasks.tsx`, `server/tasks.mjs` | — | Borrow |
| Skills screen | ✅ `src/screens/Skills.tsx` | — | Borrow |
| Settings dialog with search | ✅ `src/screens/Settings.tsx` | ◐ 3 fields in a fold-out | Borrow |
| First-run setup | ✅ `Setup.tsx`, `GuidedSetup.tsx` | — | Borrow |
| Focus mode | ✅ `App.tsx:173-217` | — | Borrow |
| Helper (subagent) pop-out window | ✅ `App.tsx:270-310` | — | Later |
| Responsive (desktop / compact / mobile) | ✅ `App.tsx:83-84` | — (fixed 3 columns) | Borrow |
| Files pane with tree | — (no tree UI found) | ✅ list of workspace files | Keep |

## 2. Slash commands

| Command | What it does | Strata | Kairos | Plan |
|---|---|---|---|---|
| `/new` | new chat | ✅ `lib/commands.ts:42` | — | Borrow |
| `/plan` | plan first, nothing runs until approved | ✅ `Chat.tsx:738` | — | Borrow |
| `/goal` | keep working until a goal is done | ✅ `Chat.tsx:737` | — | Borrow |
| `/research` | web search, read pages, answer with sources | ✅ `Chat.tsx:739` | — | Borrow |
| `/compact` | summarize older messages to free context | ✅ `Chat.tsx:740` | — | Borrow |
| `/loop` | repeat a message every N minutes | ✅ `Chat.tsx:741`, `lib/loop.ts` | — | Borrow |
| `/time-skip` | try a change on a copy, keep it only if better | ✅ `Chat.tsx:736` | — | Borrow |
| `/website` | open a site in the preview | ✅ `Chat.tsx:742` | — | Borrow |
| `/preview` | open a local file in the preview | ✅ `Chat.tsx:743` | ◐ click a file | Borrow |
| `/export` | chat as Markdown | ✅ `commands.ts:53` | — | Borrow |
| `/setup` | run setup | ✅ `commands.ts:54` | — | Borrow |
| `/tune`, `/model`, `/monitor`, `/serve`, `/tasks`, `/skills` | jump to a screen | ✅ `commands.ts:34-50` | — | Borrow |
| `/pause-for-update`, `/resume-agents` | park agents for an update | ✅ `Chat.tsx:744-745` | — | Later |
| `/subagents` | demo stats only | ◐ demo mode only | — | Skip |
| Slash menu (type `/`, arrows, Enter/Tab, Esc) | | ✅ `Chat.tsx:750,998-1023` | — | Borrow |

Ideas Strata does not have (Kairos additions, Codex / Claude Code style): `/clear`, `/help`, `/status`
(engine, context, workspace), `/workspace <path>`, `/files`, `/undo` (revert the last write),
`/diff`, `/log` (open this run's JSONL), `/stop`, `/retry`, `/vision` (attach an image for the model).

## 3. Command palette and shortcuts

| Feature | Strata | Kairos | Plan |
|---|---|---|---|
| Command palette Ctrl+K, fuzzy, `>` `#` `@` scopes | ✅ `src/app/CommandPalette.tsx` | — | Borrow |
| Rebindable shortcuts dialog | ✅ `src/app/Shortcuts.tsx` | — | Borrow |
| Ctrl+N new, Ctrl+B sidebar, Ctrl+, settings, Ctrl+/ shortcuts | ✅ `commands.ts:42-46` | — | Borrow |
| Ctrl+1…6 recent chats, Ctrl+Alt+n screens | ✅ `commands.ts:63-64` | — | Borrow |
| Restart engine / unload model shortcuts | ✅ `commands.ts:48-49` | — | Borrow |
| Enter sends (or Ctrl+Enter), Shift+Enter newline | ✅ `Shortcuts.tsx:11,23-24` | ◐ Ctrl+Enter runs | Borrow |

## 4. Composer

| Feature | Strata | Kairos | Plan |
|---|---|---|---|
| Auto-growing input, per-chat drafts | ✅ `Chat.tsx:817-891` | ◐ plain textarea, last task remembered | Borrow |
| Attach files and folders (64 files / 256 KB, skips `.git`, `node_modules`) | ✅ `ComposerControls.tsx:121-187` | — | Borrow |
| PDFs (12 MB) | ✅ `lib/chat-attach-file.ts` | — | Borrow |
| Photos: PNG/JPEG/WebP, 3 per message, paste, drag-drop | ✅ `lib/chat-photos.ts`, `DropZone.tsx` | — | Borrow (our engine has vision) |
| Dictation (Web Speech) | ✅ `DictationControl.tsx` | — | Borrow |
| Mode picker: Chat only / Ask first / Read only / Auto | ✅ `ComposerControls.tsx:18-28` | — (always "auto", but write-only-in-folder) | Borrow |
| Reasoning effort: Off/Low/Medium/High/Max + thinking-token limit | ✅ `ComposerControls.tsx:29-36` | — | Borrow |
| Model picker in header | ✅ `ChatModelPicker.tsx` | — | Borrow |
| Folder chip (working folder per chat) | ✅ `FolderChip.tsx` | ◐ typed path field | Borrow |
| Sampling drawer: temperature, top-p, top-k, repeat penalty, seed, max tokens | ✅ `src/app/SamplingDrawer.tsx` | ◐ max tokens only | Borrow |
| Send while busy: wait / queue / steer | ✅ `lib/while-busy.ts` | — | Borrow |
| Stop | ✅ | ◐ stops between turns | Borrow |

## 5. Conversation

| Feature | Strata | Kairos | Plan |
|---|---|---|---|
| Multi-turn chat (follow-ups keep context) | ✅ | — (each Run starts fresh) | Borrow — **most important gap** |
| Sessions saved, unread dots, archive, auto titles | ✅ `lib/store.ts` | — | Borrow |
| Export Markdown, session log JSON | ✅ `store.ts:2209`, `lib/session-log.ts` | ◐ JSONL log per run | Borrow |
| Copy / Retry / Rewind / Branch / Quote on messages | ✅ `Chat.tsx:1098-1150` | — | Borrow |
| Markdown rendering, tables, task lists, autolinks | ✅ `Markdown.tsx` | — (plain text) | Borrow |
| Code highlighting (Prism), copy button, run preview | ✅ `SyntaxCode.tsx`, `CodePreviewBtn.tsx` | — | Borrow |
| Math (KaTeX) | ✅ `MathView.tsx` | — | Borrow |
| Thinking block ("Thought for Xs", live last line) | ✅ `ReasoningBlock.tsx` | ◐ collapsible full text | Borrow |
| Tool cards (verb · target · state, preview) | ✅ `Chat.tsx:1171-1180` | ◐ cards per call, result fold-out | Borrow |
| Stage checklist, work log, live status line (elapsed, tok/s) | ✅ `StageChecklist.tsx`, `StatusLine.tsx` | — | Borrow |
| Approvals dock (Approve / Deny / Details) | ✅ `ApprovalCard.tsx` | — | Borrow |
| Agent asks you a question (choices, own answer) | ✅ `QuestionCard.tsx` | — | Borrow |
| Plan card (approve / edit / reject / start as goal), goal bar | ✅ `PlanCard.tsx`, `GoalBar.tsx` | — | Borrow |
| Subagent rows (log, message, pop-out, stop) | ✅ `SubagentRow.tsx` | — | Later |
| Deliverables: file cards, "edited n files", +/− lines, live drafts | ✅ `Deliverables.tsx` | ◐ new files highlighted in file list | Borrow |
| Context ring + statistics popover (tok/s, TTFT, tokens, CPU/GPU/VRAM) | ✅ `ContextRing.tsx`, `TelemetryPopover.tsx` | ◐ tokens per step | Borrow |
| Auto compaction, oversize recovery | ✅ `server/agent/plugins/strata-compaction.mjs` | — | Borrow |
| Empty-chat dashboard (activity heatmap, suggestions) | ✅ `UsageDashboard.tsx` | ◐ one-line hint | Borrow |
| Corrections shown when the model uses a wrong tool name | — (server marker only) | ✅ amber "Kairos corrected the model" card | Keep |
| Stall guard (same call 3× stops, 2× warns) | — not found | ✅ `agent.rs` | Keep |

## 6. Previews / artifacts

| Kind | Strata | Kairos | Plan |
|---|---|---|---|
| HTML in sandboxed frame, reload, open outside | ✅ `ArtifactPanel.tsx:201-214` | ✅ sandboxed; IPC refused (tested) | Keep + borrow reload/open |
| Image | ✅ | ✅ | Keep |
| Plain text | ✅ | ✅ | Keep |
| Code with highlighting | ✅ | — | Borrow |
| Markdown rendered | ✅ `PreviewMarkdown.tsx` | — | Borrow |
| CSV as a table | ✅ `TablePreview.tsx` | — | Borrow (listings, orders) |
| PDF | ✅ `PdfPreview.tsx` (pdf.js) | — | Borrow |
| Video, GIF | ✅ `ChatMedia.tsx` | — | Borrow |
| Tabs, zoom, resizable split, full screen | ✅ `ArtifactPanel.tsx:301-316`, `PreviewControls.tsx` | — | Borrow |
| Live browser panel (agent drives a browser) | ✅ `LiveBrowserPanel.tsx` | — | Later |

## 7. Agent tools and harness

| Capability | Strata | Kairos | Plan |
|---|---|---|---|
| Read / write files | ✅ `dsh-tool-fs` | ✅ `list_dir`, `read_file`, `write_file` | Keep guards, borrow edit |
| Edit part of a file (string replace) + edit recovery | ✅ `strata-edit-recovery.mjs` | — | Borrow |
| Find files / grep | ✅ `dsh-tool-fs-search` | — | Borrow |
| Shell (PowerShell) + background jobs | ✅ `tool-pwsh`, `tool-jobs` | — | Borrow (behind approvals) |
| Web fetch + web search (DuckDuckGo/Bing, or keyed providers) | ✅ `strata-search.mjs` | — | Borrow |
| Browser control (Playwright, visual browser with design inspect) | ✅ `visual-browser-tools.mjs` | — | Later |
| Subagents / delegation, workflows | ✅ preset delegation group | — | Later |
| Todo list, ask-user question | ✅ `tool-todo`, `tool-ask-user` | — | Borrow |
| Plans, goals, research modes | ✅ `server/agent/plan.mjs` | — | Borrow |
| Permission modes: manual / plan (read-only) / bypass | ✅ `server/agent/profile.mjs:41-46` | ◐ fixed: workspace-only, no delete | Borrow, keep our hard limits |
| Approval gate (asks before anything not read-only) | ✅ `strata-gate.mjs` | — | Borrow |
| Blocked folders | ✅ `strata-gate.mjs:400-418` | ✅ everything outside the workspace is blocked | Keep |
| Memory (remember / recall / forget, FTS + vectors) | ✅ `strata-memory-mcp.mjs` (no UI) | — | Borrow + add a UI |
| Working memory brief per session | ✅ `strata-working-memory.mjs` | — | Borrow |
| User rules (added to every chat) | ✅ `UserRules.tsx` | — | Borrow |
| MCP servers (your own, per model) | ✅ `profile.mjs:82-117` | — | Borrow (email, local drive) |
| Custom tools (instructions / command / MCP) | ✅ `SettingsTools.tsx` | — | Borrow |
| Skills (`SKILL.md` folders) | ✅ `server/skill-files.mjs` | — | Borrow |
| Scheduled tasks (hourly / daily / weekly) | ✅ `server/tasks.mjs` | — | Borrow |
| Image generation | ◐ built but hidden (`lib/features.ts:2`) | — | Later (your earlier idea) |
| Undeclared-tool-name correction | ◐ server returns `strata_rejected_tool_calls` | ✅ loop answers with exact names | Keep |
| JSONL log of every step and tool error | ◐ session log download | ✅ always on | Keep |
| Reasoning not resent each turn | not checked | ✅ | Keep |

## 8. Settings

| Group | Strata options | Kairos | Plan |
|---|---|---|---|
| General | language (10), while-busy behaviour, done sound, approval notifications, tray, start at login, auto-load model, auto titles, ports, download source, hide failed steps, your rules, electricity price, helper time limit, new-chat defaults | — | Borrow most; skip ports/tray for now |
| Reading & focus | font (any system font), light/dark/system, reading size, interface size 90–200%, reply width, spacing, motion, transparency, focus reading | — (dark only) | Borrow |
| Context & memory | compaction threshold, prompt-cache spread, context optimizer, RAM to keep free | — | Borrow |
| Tools | tool group switches, web search provider/key, browser, run as admin, blocked folders, your own tools | — | Borrow |
| Models (API) | 19 provider presets + custom endpoint | ◐ one engine address | Later (local first) |
| Storage | models folder, downloaded models | — | Borrow |
| Engine | — | ✅ engine address, max steps, tokens per reply | Keep (fold into Settings) |

## 9. Models and engine

| Feature | Strata | Kairos | Plan |
|---|---|---|---|
| Start / stop / restart / unload the engine from the app | ✅ | — (script + config by hand) | Borrow — would end the "launch from a terminal" step |
| Download / verify / queue models | ✅ `DownloadsPanel.tsx` | — | Borrow |
| Import `.gguf` / `.strata` | ✅ `NativeLocalModel.tsx` | — | Borrow |
| Tune for this computer, saved tunings | ✅ `NativeTune.tsx`, `AutoTune.tsx` | — | Borrow |
| Context size, threads, GPU roles, RAM headroom, presets | ✅ `ModelRun.tsx`, `GpuRoles.tsx`, `NativePresets.tsx` | ◐ fixed in a JSON config | Borrow |
| Benchmark, engine logs | ✅ `NativeOperations.tsx` | ◐ `docs/BUILD.md` tests | Borrow |
| Source-built engine recipe (q4_lite, vision) | — | ✅ `scripts/build-engine.ps1` | Keep |

## 10. Look and feel

| Item | Strata | Kairos |
|---|---|---|
| Type | GT Walsheim Pro (Regular/Medium/Bold/Black), or any system font | Segoe UI, Cascadia Code |
| Theme | light by default, dark, system | dark only |
| Accent | emerald `#10b981` (light) / `#34d399` (dark) | amber `#e3a53b` |
| Corners | 8 / 14 / 20 / 24 px and capsules; concentric | 6–10 px |
| Depth | "liquid glass": translucent nav, header and composer over crisp cards; transparency setting | flat panels |
| Icons | 58-symbol duotone SVG sprite | text glyphs (✓ ✗ ▸) |
| Motion | 160 ms ease, reduced-motion aware | none |

**Font licence to check before we ship it:** Strata's docs say the web app's font is under the
SIL Open Font License 1.1 (`docs/HOW_IT_WORKS.md:75`), but GT Walsheim Pro is normally a paid
Grilli Type font. Until that is confirmed, Kairos should use a free face instead of copying the files.

## How we could borrow it

Strata's interface is a React app (`app/host/src`, ~300 TypeScript files, ~15,000 lines of CSS)
backed by a Node host server and DeepSeek's harness. Kairos is a Rust/Tauri shell with plain HTML.

- **A. Fork Strata's app wholesale.** Take `app/desktop` (Tauri) + `app/host` (React + Node) +
  the pinned harness, rebrand to Kairos, point it at our source-built engine, then add Kairos's
  guards (stall guard, correction cards, workspace lock) as harness plugins. Gets nearly every row
  above at once. Cost: we own a large codebase, need Node and `npm` builds, and take on
  Strata's update churn through dev → staging → main.
- **B. Rebuild in Kairos's own app.** Port features one at a time into the Rust app, copying
  Strata's design tokens and behaviour. Smaller and fully ours, but each row above is new work.

"Borrow everything, then add agent features on top" points to **A**.
