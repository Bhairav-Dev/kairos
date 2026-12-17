# Side panel

Asked for on 2026-12-16, after the engine room is in order. The model is the side panel of Claude Code's desktop app, from the owner's screenshots.

## Shape

- A panel to the right of the chat, opened and closed by one button, its width kept. Full width on a button.
- Tabs along the top with a `+` menu. An empty panel shows the same list in its middle: name, what is in it (such as `+120 -4` or `1 running`) and its keys.
- Each chat has its own tabs; they come back when the chat is opened again.

| Tab | Keys | What it shows | What Kairos has today |
|---|---|---|---|
| Changes | Ctrl+Shift+D | files this chat changed, line by line; the branch and pull request when the folder has one | nothing; the file checkpoints planned in `FORK-PLAN.md` feed it |
| Browser | Ctrl+Shift+B | a browser the person can use: address bar, back, forward, reload, open outside. A new tab lists the project's apps with their ports and a play button | a live picture of the agent's browser, look only (`LiveBrowserPanel.tsx`) |
| Files | Ctrl+Shift+F | the folder as a tree with a filter; a file opens beside it, and so does a path clicked in the chat | file previews (`ArtifactPanel.tsx`) |
| Terminal | Ctrl+` | the person's own shell tabs in the chat's folder; the agent can read one when asked | nothing; node-pty, xterm and dsh-terminal ship with the agent component |
| Background tasks | | what runs now with its time and a stop button; what finished and what failed | the board and the agent's job tools |

## The project's apps

Read from `.claude/launch.json` in the chat's folder (name, program, arguments, port), so apps set up for Claude Code appear here unchanged. Kairos starts
them, shows their output in Background tasks, opens `http://localhost:<port>` in the Browser tab, and stops the ones it started when it closes.

## Order

Terminal and Files, then Changes, then the project's apps, then a browser the person can use, then Background tasks. No side chat: the owner decided against it (2026-12-16).
