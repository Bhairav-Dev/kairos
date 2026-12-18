# Use online helpers with spending limits

Helpers work on parts of a job at the same time. Your local model stays in charge; with **Online** on, helpers can run on one
online model you choose, within limits in dollars that Kairos keeps for you.

> **Not verified:** online helpers have not been tested against a real provider. They were tested with the local model and a
> stand-in provider on the same computer (no key, no money): a helper ran and was metered, then was refused by the day's limit
> and by "no internet", and the agent finished the work itself each time. OpenRouter's reported cost follows its documentation
> and is not verified.

## 1. Add a connection

Add your provider's key as a connection in **Settings > Models**. OpenRouter and Experiential Labs work as connections.
Before you choose a provider, read what it keeps: Experiential Labs, for example, stores prompts unless you are on its paid plan.

## 2. Choose the helpers switch

**Settings > General > Helpers**, or in a terminal:

```powershell
kairos helpers                         # the switch, the online model, the limits, what was spent today
kairos helpers off                     # no helpers: their tools are not given to the model at all
kairos helpers local                   # helpers on this computer's model (the default)
kairos helpers models                  # the online models you can choose
kairos helpers online CONNECTION MODEL # helpers on one online model
```

## 3. Set the limits

```powershell
kairos helpers limit 1 5               # at most $1 per job and $5 per day (the defaults); 0 means no limit
```

OpenRouter reports what each answer cost. For another provider, tell Kairos the price, or online helpers stay refused while limits are on:

```powershell
kairos helpers price 2 8               # dollars per million tokens in, and out
```

## 4. Check it

```powershell
kairos helpers check                   # is the online model reachable?
kairos helpers spent                   # the last requests and what each cost
```

## How the limits behave

- Before every online request Kairos checks the connection and the limits. A request over a limit, or with no connection, is
  **not sent**. The helper answers with the reason, and the agent does that part itself.
- The limit stops the **next** request: one already running finishes.

## What leaves your computer

- The task the agent writes for the helper.
- Whatever the helper reads with its tools (files, command output): helpers have the agent's tools, under the chat's mode.
- **Not** the chat itself, and **never** vault secrets: the vault tools only give names.

**Not yet:** showing what will leave before the first time in a chat (Settings says it in one line), limiting which files a helper
may read, and a price list fetched from OpenRouter.
