# Use the side panel

The side panel sits to the right of the chat. Press **Ctrl+J** to show or hide it; drag its edge to change its width.
It follows the chat that is open.

| Tab | What it is for |
|---|---|
| **Browser** | A browser you can use, and watch the agent use. It is the agent's own browser, so a sign-in you make there is the agent's too, and it is kept across restarts ([Stay signed in](Stay-Signed-In)). It fits the panel, or can take a desktop size. **Full screen** fills the window (Esc leaves it); the **globe** button opens the page in a normal browser window, for Google and "verify you are human" checks. |
| **Terminal** | Real terminals in the chat's folder. |
| **Files** | The chat's folder. Pictures and videos have [edit buttons](Edit-Pictures-and-Video) under them. |
| **Changes** | What the chat changed, turn by turn, and [Take back](Take-Back-a-Change). |
| **Activity** | What the agent did, asked and was refused, and a replay of each run. |
| **Tasks** | The [to-do list](Run-a-To-Do-List), downloads and terminals that are running. |
| **Artifacts** | The [library and the dashboard](Keep-Artifacts-and-a-Dashboard). |
| **Memory** | [What Kairos knows](What-Kairos-Knows) about you and your work: correct it, forget it, undo it. |
| **Vault** | The [secrets](Use-the-Secrets-Vault) the agent may use by name, and [saved logins](Stay-Signed-In). |

## Run your project's apps

If the chat's folder has a `.claude/launch.json`, its apps appear in the Browser tab with a **play** button. Apps already set up for
Claude Code appear unchanged. Press play: Kairos starts the app, and opens `http://localhost:<port>` in the panel's browser.

From a terminal in that folder:

```powershell
kairos apps                # the project's apps
kairos apps start shop     # start one
kairos apps log shop       # its output
kairos apps stop shop      # stop it
```

A `launch.json` looks like this:

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "shop", "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5173 }
  ]
}
```

## In the terminal instead

`kairos changes`, `kairos activity`, `kairos apps`, `kairos todo`, `kairos artifacts` and `kairos vault` show the same things.
The panel's browser and terminals are in the window only.

**Not yet:** dragging files into the panel, more than one browser tab.
