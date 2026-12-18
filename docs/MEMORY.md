# Memory for years: the design

The goal: one Kairos that remembers everything you talked about, across chats, the window and the terminal, for years, and can say
where it remembers it from. The plan and the research behind it are in [ROADMAP.md](ROADMAP.md), section 2. This page is how it is
built, in three steps. Each step is useful alone; each later step builds on the one before.

## What exists today

- Every chat is one file, `%USERPROFILE%\.kairos\data\chats\<id>.json`, with each message and its time. Window and terminal chats
  are saved the same way.
- `server/cognitive-memory.mjs`: short notes the model saves itself (`memory_remember`), 500 per folder, recalled only at a chat's
  first turn, matched by hashed words. Node's built-in SQLite with word search (FTS5) is already used there and in
  `server/workspace-index.mjs`.
- **Archived chats are deleted after seven days** (`src/lib/store.ts`, `ARCHIVED_CHAT_RETENTION_MS`). For memory this must stop.
- The agent cannot look at any other chat.

## Step 1: every chat kept and searchable

1. **Keep every chat.** The seven-day delete of archived chats is turned off. Archived means out of the list, not gone. A chat is
   deleted only when you delete it, and then it is also removed from the search index (a delete that really deletes).
2. **A search index of all chats** (`server/chat-index.mjs`, its own SQLite file beside the chats). One row per message: the chat,
   its title, its folder, who said it, and when. Word search ranked with BM25, which the research found the strongest cheap
   default. The index is updated when a chat is saved, and at start for anything saved while Kairos was closed. Adding and
   being searchable are two steps: the status says how many messages are not indexed yet, never silently missing.
3. **Two tools for the agent:**
   - `chat_search(words, from?, to?, folder?)`: the best matching passages across all chats, each with its chat, date and
     who said it. Dates are part of the search ("last week", "in November"), not a filter after it.
   - `chat_read(chat, message?)`: opens a chat at the passage, with the messages around it.
   The agent decides when to look; its instructions say to look whenever you refer to something said before. Its answer says
   where a memory comes from (an earlier chat, with its date) or that it comes from the model itself.
4. **Same in the window and the terminal:** a search box over all chats in the window (results open the chat at the message),
   and `kairos recall WORDS [--from DATE] [--to DATE]`.
5. **Rules kept from the plan:** only your chats, notes and job results are memory; text from web pages or files the agent read
   is not memory unless you say so, and text in a memory is never an instruction. Vault secrets do not reach a chat: tool results
   are cleaned of them before the model sees them (a secret you type into a message yourself is not cleaned).

Test: chats about distinct made-up subjects across several days, then questions in a new chat that need them ("what did we decide
about X last Tuesday?"); measured how often the right chat and passage are found, and how much each search adds to the answer's
time on this computer.

## Step 2: search by meaning

Word search misses a paraphrase ("the shirt shop" vs "the clothing store"). Step 2 adds a small local embedding model, run on the
processor (the graphics card is full with the main model), and mixes its ranking with the word search. QMD (MIT) is tried first,
as the roadmap says, and tested on this computer before it is relied on. This step needs a model download; its size is shown
and it waits for a yes.

## Step 3: pages about you and your work

Compiled Markdown pages by subject (you, the business, each project), readable in Obsidian, each fact linked to the chat it came
from, written while the computer is idle. No page is used before it passes its test questions (the WiCER check in the roadmap),
and two facts that disagree are asked about, not merged. A Memory screen shows them: see, correct, forget. Backups of the chats,
the index and the pages.

## Not in this design

- An online memory service: everything stays on this computer.
- Training the model on your chats.
