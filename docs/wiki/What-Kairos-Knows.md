# What Kairos knows about you and your work

Kairos reads your chats when nothing else is running and keeps the things worth remembering: who is who, what you decided, how you
like things done, what is still open. You can see every line, correct it, forget it or undo it. Everything stays on this computer.

This builds on [Remember earlier chats](Remember-Earlier-Chats): that finds passages of old chats, this keeps the facts themselves.

## See it

**In the window:** press **Ctrl+J** and open the **Memory** tab.

| View | What it shows |
|---|---|
| **You** | What it knows about you and how you want things done, and the notes the agent saved itself |
| **Pages** | People, products, projects, shops, suppliers, tools: what is true now, and what was before (struck through) |
| **Open** | Things to do and dates coming up |
| **Changes** | What was learned, changed or corrected lately, each with **Undo** |

**In a terminal:**

```powershell
kairos memory you
kairos memory pages moss planter
kairos memory threads
kairos memory changes
```

**As files:** `Documents\KairosData\Memory` holds the same as Markdown pages, which you can open in Obsidian or Vim.

## Correct it

Every line has buttons: **Correct**, **Pin** (Kairos never changes a pinned line), **This is done**, and **Forget**. In a terminal the
number in front of a line is its own:

```powershell
kairos memory fix 12 The Moss planter costs 58 dollars
kairos memory forget 12
kairos memory undo 40
kairos memory add "We ship with UPS" --about shipping
```

On a page, edit a line and your words count; delete a line and it is forgotten; add a line under **Now** and it is remembered. What you
write under **My notes** is yours: Kairos never changes it and never reads it. Keep the mark at the end of a line (`^f12`).

When two things you said disagree and you did not say that something changed, Kairos uses the newer one, marks it, and asks once which is
right: **newer**, **older** or **both**.

## Keep something out

- **One chat:** `kairos memory skip CHAT` (its id is in `kairos chats`). What was learned from it is removed.
- **Delete a chat** and everything learned from it goes too, the undo list included.
- **All of it:** **Stop learning** in the Memory tab, or `kairos memory learn off`.
- Passwords, keys and card numbers are never kept, and neither is anything that is in the [vault](Use-the-Secrets-Vault).

A forgotten line can be brought back for a day with **Undo**; then its words are erased. The same words are not learned again.

## When it reads

Only when a model is already loaded, no chat is working, the chat has been quiet for ten minutes, and at least 10 GB of memory is free. It
stops the moment you write. It takes a few seconds for a chat, with the local model only, never an online one.

## How it decides what is true

The model only names facts and answers small questions; ordinary code keeps the list and writes the pages.

1. The model names what is worth keeping, with your exact words for each.
2. Code checks that you really said those words, in your own message and not in pasted text.
3. The model is asked again, separately: did the person really state or decide this? Only a yes is kept.
4. The fact is joined to what is known: new, the same, changed, finished, or in conflict.

With the first message of a new chat Kairos adds a short "You" (at most about 500 tokens) and, once a day, what is due. Facts are also found
by the memory search, and an old passage that was changed later is marked as such.

How well it does on made-up chats: [`docs/MEMORY.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/MEMORY.md). It misses some things
and can get one wrong, which is why every line shows the chat it came from. What it misses is still found by searching your chats.
