# The agent's tools

What the agent can use, by group. The groups in the first table can be switched on and off in **Settings > Tools**. What each
tool may do also depends on the chat's mode (see [Settings](Settings) and [Safety and privacy](Safety-and-Privacy)).

## Groups you can switch

| Group | What it lets the agent do | Asks first in **Ask first** mode |
|---|---|---|
| Run commands | Run PowerShell or bash commands | Yes |
| Read and change files | Read, create and edit files in the chat's folder | Yes, for changes |
| Find files and text | Look for files by name and search inside them (only reads) | No |
| Long-running jobs | Start a slow command in the background and check on it later | Yes |
| Open web pages | Read a web page | Yes |
| Search the web | Search for fresh information | Yes |
| Helper assistants | Start [helpers](Use-Online-Helpers) that work on parts of a task at the same time | No |
| Goals | Keep working on a `/goal` until it is done | No |
| Questions for you | Stop and ask you, with answers to pick from | No |
| To-do list | Keep its own checklist while it works on a big task | No |
| Skills | Use your saved skills when they fit | No |
| Show results | Show a page or file in the preview next to the chat | No |
| Browser | Drive a browser on your own Chrome or Edge, in a separate empty profile. Off until you turn it on. | Yes, every action |

"Asks first" is a plain-words hint: in **Ask first** mode the approval gate asks before anything that is not provably look-only.

## Kairos's own tools

Served by Kairos's own tool server, which also drives the browser in the [side panel](Use-the-Side-Panel).

| Group | Tools | Guide |
|---|---|---|
| Browser | `browser_open`, `browser_navigate`, `browser_click`, `browser_type`, `browser_fill_form`, `browser_press_key`, `browser_scroll`, `browser_snapshot`, `browser_take_screenshot`, `browser_wait_for`, `browser_tabs`, `browser_handover` (hands the page to you) and more | [Use the side panel](Use-the-Side-Panel) |
| Vault | `browser_sign_in`, `secret_list`, `browser_fill_secret`, `secret_web_request` | [Use the secrets vault](Use-the-Secrets-Vault) |
| Artifacts | `artifact_save`, `artifact_list`, `artifact_read`, `dashboard_update` | [Keep artifacts and a dashboard](Keep-Artifacts-and-a-Dashboard) |
| Pictures and video | `media_info`, `image_edit`, `video_edit`, `video_frames`, `audio_extract` | [Edit pictures and video](Edit-Pictures-and-Video) |

In **Read only** mode the vault tools refuse, artifact tools only read, and media tools only look.

## Memory

Two kinds:

- **Earlier chats** (`memory_search`, `memory_read`, Kairos's own tool server): search everything said in every chat, by words and
  by meaning, re-ranked, and open a chat at a message. They only read, so they never ask first and work in **Read only** mode.
  Matching earlier chats are also added to each message by themselves, with the facts Kairos keeps from them. See
  [Remember earlier chats](Remember-Earlier-Chats) and [What Kairos knows](What-Kairos-Knows).
- **Saved notes** (`memory_remember`, `memory_recall`, `memory_list`, `memory_forget`): short notes the model saves itself, or
  after phrases like "from now on", recalled at a chat's first turn.

## Two chats at once

Each call to Kairos's own tools carries the chat it comes from, so a chat in the terminal and one in the window each act in their
own folder and browser. A helper's calls count for the chat that started it. The model itself answers one chat at a time: a message
that waits behind another chat says so.
