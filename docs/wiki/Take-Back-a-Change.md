# Take back a change, and read the activity feed

Before the agent may change files, Kairos keeps an **undo point** of the chat's folder. You can take back a whole turn, or single
files, and see everything the agent did, asked and was refused.

## Take back a turn in the window

1. Press **Ctrl+J** to open the side panel, and choose **Changes**.
2. Each turn that changed files is listed, with its diff line by line.
3. Press **Take back** on the turn. Changed files go back to how they were, and files the turn created are removed.

To take back a single file, use the small take-back button on that file's line. If a file was changed again after that turn,
Kairos asks first: **Keep them** or **Take back anyway**.

## Take back a turn in a terminal

Run these in the chat's folder:

```powershell
kairos changes              # what the agent changed here, turn by turn
kairos changes 2            # the diff of turn 2
kairos changes undo 2       # take turn 2 back
kairos changes undo 2 src\app.js   # take back only these files
```

Taking back keeps an undo point of the folder as it is now first, so a take-back can itself be taken back.

## Read the activity feed

The **Activity** tab of the side panel lists what the agent did, what it asked you, and what was refused.
Each run is recorded step by step, with who said yes or no and what the browser showed, so you can replay it.

```powershell
kairos activity             # the feed
kairos activity --refused   # only what was refused
kairos activity --asked     # only what it asked
kairos activity run 1       # one run, step by step
```

## What undo points cover

- Any folder, whether it is a git repository or not. Undo points live in a store of Kairos's own: the project's own repository is never touched.
- Points are taken in **Ask first** and **Auto** modes, before the agent may change files. A turn that changed nothing leaves none behind.
- **Left out:** what `.gitignore` names, `node_modules` and the like, model weights, files over 40 MB, and repositories inside the folder.
  A whole drive, a home folder or `Documents` as the chat folder get no undo points.
- **Kept:** 120 points and 30 days. The activity feed keeps 150 runs and 60 days.

Undo points cover files in the folder. They cannot take back things outside it, such as a web form the agent submitted or a
command's effect elsewhere on the computer. See [Safety and privacy](Safety-and-Privacy).
