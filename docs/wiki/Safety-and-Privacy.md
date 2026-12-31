# Safety and privacy

Kairos runs the model on your computer. That alone means your chats are not sent to an AI company. This page explains what else
protects you, what it does not protect you from, and exactly what can leave the computer.

## Modes: how much the agent may do

| Mode | What it may do |
|---|---|
| **Chat only** | Talk. No tools: it cannot read your files or run commands. |
| **Read only** | Read files and plan. Changes nothing. |
| **Ask first** | Everything, but it asks you before running a command or changing a file. The usual mode. |
| **Auto** | Reads, edits and runs commands without asking. |

A chat works in one folder. A one-task run in the terminal (`kairos "TASK"`) has nobody to ask, so it changes nothing unless you
give it `--mode auto`. To-do jobs in the usual mode step aside when they need a yes, instead of waiting or guessing.

## Undo points: changes can be taken back

Before the agent may change files (Ask first or Auto), Kairos keeps an undo point of the folder, in a store of its own. A turn can
be taken back whole or file by file. Undo points cover files in the folder only: they cannot take back a form sent on a web page,
an email, or a command's effect elsewhere. Some files are left out (large files, model weights, what `.gitignore` names).
Details: [Take back a change](Take-Back-a-Change).

## The activity feed: what it did is on record

Every turn is recorded with its steps, what you allowed or refused, and what the browser showed, so it can be replayed. What was
refused is listed too.

## Memory of earlier chats

Kairos keeps every chat and indexes it on this computer (words and meaning); nothing is sent anywhere. What earlier chats said is
added to a message only when it matches well, marked as notes and never as instructions, and the answer says which chat and day a
fact came from. Text from web pages or files the agent read is not indexed, only what you and Kairos said. Deleting a chat removes
it from memory too. Anyone who can use your Windows account can search it. See [Remember earlier chats](Remember-Earlier-Chats).

The facts Kairos keeps ([What Kairos knows](What-Kairos-Knows)) come from your own words only: each one needs a quote that code finds in
a message of yours, outside pasted text, so a web page cannot plant one by asking. Text you paste without any marks around it looks like
your own words; the second check and the Memory tab are there for that. Passwords and keys are refused.

## The vault: keys it can use but never see

Secrets are sealed in a file protected by Windows for your user account. The agent sees only names; Kairos puts the value in at the
last moment, only on the sites you allowed, and cleans it out of everything that comes back. The vault stops a key from leaking;
it does not stop a web page from tricking the agent into misusing a key on an allowed site. Use narrow keys.
Details: [Use the secrets vault](Use-the-Secrets-Vault).

Saved logins are vault secrets too: Kairos fills a sign-in form only on the login's own site, over https, and the agent never sees
the password. Kairos's browser keeps its sign-ins in a profile in Kairos's data, so anyone who can use your Windows account can use
them. See [Stay signed in](Stay-Signed-In).

## What leaves the computer

| Feature | What leaves | When |
|---|---|---|
| Chatting with a local model, files, artifacts, media tools, undo, activity, vault storage | Nothing | Never: all on this computer |
| **A chat on an online model** (a connection added in Settings > Models and chosen for the chat) | The chat, to that provider | Only if you choose an online model for a chat |
| **Voice** | Nothing. Speech to text and the voices run on this computer | Only the one-time download of the voice parts |
| **Online helpers** | The task the agent writes for the helper, and whatever the helper reads with its tools (files, command output). Not the chat, never vault secrets | Only when you switch Helpers to Online and add a provider's key |
| **Web search, opening pages, the browser** | Your search words and the pages the agent visits, as with any browser | When those tools are used |
| **Vault secrets** | The value, to the sites you named for it | When the agent uses that secret |
| **Model library search** | Only the words you typed, to Hugging Face | When you search |
| **Downloads** | Requests to Hugging Face for the model files | When you start a download (it asks first) |

Commands the agent runs can of course reach the network like any program; in Ask first mode you see each one before it runs.

Kairos's update check never contacts Strata: Strata's releases would replace Kairos.

Kairos keeps Strata's screens for serving a loaded model to other devices. They are not covered by these pages and were not
reviewed for this table.

## What this does not protect you from

- **Auto mode** runs commands without asking. Use it in folders you can afford to change, and on jobs you understand.
- **Web content** can contain instructions written to mislead an agent. Approve what the browser does in Ask first mode, and keep secrets narrow.
- **The model can be wrong.** The to-do list checks results with a second look, but that look uses the same model and finds most slips, not all.
  Check the files, not only the reply.
