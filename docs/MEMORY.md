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

Both kinds of search from the start, fused into one ranking (reciprocal rank fusion), then re-ranked:

- **Words:** SQLite FTS5 with BM25 (built into Node, already used in Kairos). The strongest cheap default as the collection grows.
- **Meaning:** a small local embedding model on the processor (the graphics card is full with the main model), so "the shirt shop"
  finds "the clothing store". Its download is shown with its size and waits for your yes.
- **Re-ranking** of the top results by a small local re-ranker, if it is fast enough on this processor; measured before it is kept.
- **Dates and scope are part of the search**, not a filter afterwards: "last week", "in the Printify chats", "this folder".

QMD (MIT) does words + meaning + re-ranking over Markdown with small local models and can run inside the host: it is tried first,
on this computer, because of its open Windows problems. If it fails, the same is built on SQLite FTS5 plus a vector table.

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
- Only your own words and the work's results become memory. Text from web pages, files or emails the agent read is not memory unless
  you say so, and text in a memory is never an instruction (planted memories are tested for). Vault secrets never go into memory.
- Optional: changes to the profile wait for your yes.
- Backups of the records, the index and the pages.

## Order of building

1. **Records and hybrid search:** keep every chat, the index (words + meaning, QMD tried first), quick recall, `memory_search` and
   `memory_read`, and `kairos recall`. Needs the embedding model download (asked first).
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
