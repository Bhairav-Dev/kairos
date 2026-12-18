# Memory for years: agentic hybrid RAG with knowledge compilation

The goal: one Kairos that knows you. It remembers what you talked about, who and what matters to you, what you are in the middle
of, and how you like things done, across chats, the window and the terminal, for years, and it can say where it knows each thing
from. Everything stays on this computer.

The shape was decided on 2026-12-16 and checked against the research on 2026-12-17 ([ROADMAP.md](ROADMAP.md), section 2):
raw records kept as they were, **hybrid search** (by words and by meaning), an **agent that decides how to look**, and **knowledge
compilation** into checked pages, kept up while the computer is idle. This page is how it is built. The loop that makes Hermes feel
like it never forgets (below) is how the store gets fed.

## The layers

```
  you ──► chats, notes, job records, your folders            1. raw records   (never rewritten)
              │
              ├──► index: words (BM25) + meaning (embeddings)  2. hybrid search
              │
              └──► idle compiler ──► pages: You, people,      3. knowledge compilation
                                     projects, shops, threads,     (checked, sourced)
                                     skills, diary
                                              │
  your message ──► quick recall (no model call) + the agent's  4. agentic retrieval
                   own searches, reads and follow-ups ──► answer with its sources
```

### 1. Raw records

Every chat (window, terminal, to-do jobs, helpers' results), notes you give it, and folders you name (an Obsidian vault, a
business folder). Kept forever and never rewritten: the seven-day delete of archived chats is turned off, and deleting something
really deletes it, from every layer. Adding and being searchable are two steps; the status shows what is not indexed yet.

### 2. Hybrid search

Both kinds of search from the start, then re-ranked (decided on 2026-12-18, after measuring on the test laptop):

- **Words:** SQLite FTS5 with BM25 (built into Node, already used in Kairos).
- **Meaning:** Qwen3-Embedding-0.6B (Q8_0 GGUF, Apache-2.0), run by llama.cpp's `llama-server` on the processor (the graphics card is
  full with the main model): 145 ms to embed a question; indexing about 130 tokens a second on 4 cores.
- **Re-ranking:** hindsight-ai's `hs-rerank-1` (MIT, a 114M cross-encoder trained for conversation memory), int8 ONNX on the
  processor, in a process of its own (the voice engine loads another copy of the ONNX runtime). The candidates of both searches
  are merged and the re-ranker orders them.
- **Dates and scope are part of the search**, not a filter afterwards: "last week", "in the Printify chats", "this folder".

**Measured on 2026-12-18** (31 questions about made-up chats on different days, 6 of them reworded with no shared key words;
175 passages of about 231 words, many of them decoys on the same subjects; 4 processor cores, no chat running):

| Search | Right passage first | In the top 3 | Reworded, first | Time to re-rank 20 |
|---|---|---|---|---|
| Words only | 16/31 | 17/31 | 0/6 | |
| Meaning only | 28/31 | 30/31 | 5/6 | |
| Words + meaning, fused, no re-ranker | 18/31 | 25/31 | 1/6 | |
| + hs-rerank-1 | 31/31 | 31/31 | 6/6 | 1.4 s (2.3 s worst) |
| + Qwen3-Reranker-0.6B | 29/31 | 30/31 | 6/6 | 50 s (57 s worst) |

Fusing the two rankings without a re-ranker was worse than meaning alone (word matches on small talk and decoys); the re-ranker
fixed that. Qwen3-Reranker is too slow for every answer here. The test set was written for this test and is small.

**Built on 2026-12-18 (step 1), and measured again through Kairos's own code** (the same 31 questions; each made-up passage a chat
of its own; 4 processor cores): the right passage first for 31/31, reworded 6/6; about 2 s a search (median, 4 to 6 s at worst,
the first one starting the models); the recall note held the answer for 22/31 questions, with 1 wrong passage among the 22 notes;
an unrelated question added no note. Indexing the 117 passages of the test laptop's real chats took 95 s.

What the measuring changed: on whole passages the re-ranker gives the best order, but a fact inside a long passage of small talk
scored as low as 0.002 even when it ranked first, so a fixed bar on whole passages dropped right answers. Each result shown is
therefore scored again in 60-word windows: its best window is its match score (right answers mostly 0.57 to 1.0, wrong ones mostly
under 0.14, unrelated questions 0.000) and the part quoted. A memory goes into the note at 0.4 or more; the search tool hides
nothing and says when nothing matches well.

QMD was looked at first and left out: open Windows problems (hangs, broken installs, its native part blocked by Smart App
Control), and its own copies of SQLite and llama.cpp inside the host.

### 3. Knowledge compilation

While no chat is working (the one model slot belongs to you first), a compiler reads new records and keeps Markdown pages:

- **You:** a profile always in the prompt (about 1,500 to 2,500 tokens, put in once per chat so the prompt cache keeps it cheap):
  your business, how you like answers, your decisions.
- **Subjects:** one page per person, project, product, shop, supplier, tool: what is true now, what changed and when.
- **Open threads:** things said and not finished ("launch the hoodie drop Friday"), with dates; brought up when due, closed when done.
- **Skills:** after real work or a correction, the steps that worked and your preferences for the job (the skills Kairos already reads).
- **Diary:** a dated paragraph per chat.

Every fact links to the record it came from. A page is used only after it passes test questions made from its own sources, and
what it dropped is put back (the WiCER check: unchecked compilation failed badly in 53 to 60% of cases). Two facts that disagree
are not merged: the newer is used and you are asked once. The compiler works in small pieces that can stop and continue, makes no
doubles, and reports what it covered and what it changed. Pages are plain Markdown, readable in Obsidian or Vim.

### 4. Agentic retrieval

- **Quick recall before every answer:** a search with no model call (milliseconds) over the pages, threads and diary adds the few
  lines that match well, with their sources. The small local model does not have to remember to look.
- **The agent's own looking:** tools `memory_search` (hybrid, over pages and records, with dates and scope), `memory_read` (a page
  or a chat at the exact passage) and `memory_note` (save something now). It plans its own searches: rewords a question, searches
  again, follows a page's links to its sources, and stops when it has enough. Research: an agent searching saved records as files
  beat plain RAG (72.5% against 48.5%) but is slow, and does best after a ranked search, so ranked search comes first and the
  agent's looking goes from there.
- **Every answer says where it comes from:** a page, an earlier chat (with its date), or the model itself.

## You stay in charge

- A **Memory** screen and `kairos memory`: the profile, pages, threads, skills, what the compiler last changed, and what is not
  indexed yet. Correct, forget (from every layer), pin what must never change.
- Kairos's memory is Kairos's own: it never reads from or writes to another application's data.
- Only your own words and the work's results become memory. Text from web pages, files or emails the agent read is not memory unless
  you say so, and text in a memory is never an instruction (planted memories are tested for). Vault secrets never go into memory.
- Optional: changes to the profile wait for your yes.
- Backups of the records, the index and the pages.

## Order of building

1. **Records and hybrid search:** keep every chat, the index (words + meaning), the re-ranker, quick recall, `memory_search` and
   `memory_read`, and `kairos recall`. The parts are set up like the voice: pinned and checked, or taken from a copy already on
   the computer when its checksum matches.
2. **Compilation:** the idle compiler, the profile, subject pages with their checks, open threads, the diary; the Memory screen and
   `kairos memory`.
3. **Learning from work:** skills from experience, and the agent's deeper multi-step looking measured against the simple recall.

Each step is tested with made-up chats spread over days and questions that need them. Measured: how often the right memory is found,
how much time it adds to an answer on this computer, and whether a wrong or planted memory gets through.

## Taken from Hermes (checked on 2026-12-18)

From the Hermes Agent docs (hermesagent.com: memory, memory-providers, sessions, skills): a small profile and notes always in the
prompt (1,375 and 2,200 characters), a background review after each turn that saves memory and skills, skills written from
experience, and FTS5 search over past sessions when the agent decides to. Its deeper user model (Honcho) is a plugin on Honcho's
cloud or self-hosted. Kairos keeps the loop and goes further: hybrid search, checked compiled pages instead of two small files,
recall that does not wait for the model to decide, and open threads.

## Not in this design

- An online memory service: nothing leaves this computer.
- Training the model on your chats.
