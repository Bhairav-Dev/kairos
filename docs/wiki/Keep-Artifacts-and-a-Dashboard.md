# Keep artifacts and a dashboard

Kairos keeps a library of pages, documents and tables for you, across chats, with every version. A dashboard of cards on top
shows the figures you want to see at a glance, and the agent keeps it up to date.

## Ask the agent

Say it in plain words:

- *"Save this price list to my library."*
- *"Keep today's order count on my dashboard."*
- *"Read the price list from my library, raise every price by 5% and save it as a new version."*

The agent uses its artifact tools (`artifact_save`, `artifact_list`, `artifact_read`, `dashboard_update`). In **Read only** mode it
can read the library but not save to it.

## See them

**In the window:** press **Ctrl+J** and open the **Artifacts** tab. The dashboard's cards are at the top; below is the library.
Pages are shown in a sandboxed frame: their scripts run, but they cannot reach Kairos's own page, data or storage. Markdown is
rendered and tables are shown as tables. Each artifact has a version picker.

**In a terminal:**

```powershell
kairos artifacts                  # the library, newest first
kairos artifacts prices           # search by words
kairos artifacts show ID          # the newest version; add N for version N
kairos artifacts versions ID      # every version
kairos artifacts dashboard        # the dashboard's cards
```

## Keep, export and restore

```powershell
kairos artifacts save report.md --title "Weekly report"   # keep a file; --id ID adds a new version of an artifact
kairos artifacts export ID out.md [N]                     # write a version to a file
kairos artifacts restore ID 2                             # make version 2 the newest again
kairos artifacts rm ID
```

A new version never overwrites an old one. "Restore" saves the old one again as the newest.

## Set a card yourself

```powershell
kairos artifacts card orders-today --value 12 --label "Orders today"
kairos artifacts card note --text "Supplier closed on Friday"
kairos artifacts card orders-today --remove
```

A card is a value with a label, a short text, or a table. Each change to a card is a version too.

## What it holds

HTML pages, Markdown, SVG, CSV, JSON and plain text.

**Not yet:** the agent's "show a result" preview feeding the library, editing in the panel, and a dashboard that refreshes by
itself on a schedule (a [to-do job](Run-a-To-Do-List) can ask the agent to update it).
