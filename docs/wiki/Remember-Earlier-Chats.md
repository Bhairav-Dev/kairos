# Remember earlier chats

Kairos keeps every chat and can search all of them, by words and by meaning, on this computer. When you write a message, the parts
of earlier chats that match it are added to it, so Kairos can answer "what did we decide about the hoodie drop?" in a new chat. It
says which chat and day a remembered fact comes from. Nothing leaves the computer.

## Set it up once

Memory searches by words straight away. To search by meaning too ("the shirt shop" finds "the clothing store"), it needs four
parts, about 977 MB in all:

| Part | Size | Licence |
|---|---|---|
| Embedding engine (llama.cpp, processor build) | 28 MB | MIT |
| Re-ranker runtime (ONNX Runtime, tokenizers; only the Windows files are kept) | 116 MB download | MIT, Apache-2.0 |
| Search by meaning (Qwen3-Embedding 0.6B) | 639 MB | Apache-2.0 |
| Re-ranker (hs-rerank-1) | 195 MB | MIT |

**In the window:** Settings > Context and memory > **Memory of earlier chats** > **Set up memory**.

**In a terminal:**

```powershell
kairos memory setup
```

Every file is pinned and checked against its checksum. A file already on this computer with the same checksum (in the model
library's folders, or a folder you name with `--from D:\Models`) is copied instead of downloaded. Kairos keeps its own copy: it
never runs another program's files in place.

After setup, Kairos reads every chat by meaning while no chat is working. It never slows a chat down; on the test laptop it took
95 seconds for 117 passages. `kairos memory` shows how many are still waiting.

## Use it

- **Just ask.** "When does the new jacket come out?" in a new chat: a line under the answer says
  **Remembered from 1 earlier chat**; open it to see which chat and day, and to open that chat.
- **Ask it to look.** "Look through your memory: what price did we settle on?" The agent searches with `memory_search` and opens a
  chat with `memory_read`. Both only read, so they never ask first and work in **Read only** mode too.
- **Search yourself.** In the window, the chat search (the search button beside **Chats**, or **All chats**) lists
  **Said in earlier chats** under the matching chat titles. In a terminal:

```powershell
kairos recall what did we decide about the hoodie drop
kairos recall packaging --from 2026-11-01 --to 2026-12-01
```

## Turn it down or off

- **Settings > Memory of earlier chats:** **Only when the agent searches** stops adding earlier chats to each message; the agent can
  still search when you ask. Or `kairos memory recall off` (and `on`).
- **Forget a chat:** delete it. It leaves the memory at once, word index and vectors included.
- Archived chats are kept (Strata deleted them after seven days). Archived means out of the list, not gone.

## How it finds things

Word search (SQLite FTS5, BM25) and meaning search (Qwen3-Embedding) each find their best 30 passages. The two lists are joined,
and a re-ranker (hs-rerank-1) reads the question with each passage and orders them. The best 60-word window of each result gives
its match score and is the part quoted. A memory is added to your message only when it matches well (0.4 or more), at most three,
and only from other chats.

Measured on the test laptop with 31 questions about made-up chats, 6 of them reworded so they shared no key words with the
answer: the right passage came first for 31 of 31, reworded ones included; a search took about 2 seconds; the note added to a
message held the answer for 22 of 31, with 1 wrong passage among 22 notes; an unrelated question added no note. The test set was
written for the test and is small. Details: [`docs/MEMORY.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/MEMORY.md).

**Not yet:** pages about you and your work compiled from the chats, open threads, skills learned from work, and a Memory screen to
see and correct them. These are the next steps of the design.
