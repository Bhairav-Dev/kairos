# Known limits

What is not verified, what is slow, and what is not built yet. Each guide repeats the parts that concern it.

## Not verified

- **Voice with a real microphone in the window.** Tested with a recorded microphone in the window and in the terminal. Echo
  cancelling with speakers is not verified.
- **Online helpers against a real provider.** Tested only with a stand-in provider on the same computer (no key, no money).
  OpenRouter's reported cost follows its documentation and is not verified.
- **Setting up a found model to the end.** Tested up to the question whether to fetch files; a full setup that fetches files was not run.
- **Memory over months of real chats.** Measured on 31 questions about made-up chats; how well it recalls over a long, real history
  is not known yet.
- **Saved logins on real sites.** Tested on a local test sign-in page only; real shops' sign-in pages may differ.
- **Windows' own full screen in the window.** The Browser tab's full screen fills Kairos's window; that it also takes the whole
  screen in the installed app is not verified.
- **The last two fixes in the installed app.** Media tools with two chats at once, and stills without a frame rate, pass their tests
  but were not tried again in the app.

## Slow

Under every answer a line says how fast it went: **Read** (the prompt tokens the model read new, per second), **Write**
(the tokens it wrote, per second), the tokens and the time. Hover it for the details: how many prompt tokens were new and how many
came from the conversation cache, and when the first word came. A model online shows only the writing speed.

- **The first answer of a new chat, or after the model reloads**, while the model reads Kairos's instructions: 50 to 80 seconds on
  the test laptop (6 GB GTX 1660 Ti). Later answers took 2 to 4 seconds.
- **Chats take turns at the model.** The local model answers one chat at a time, at full speed; a second chat waits about one
  answer (measured: one chat 6.8 s; two 7.1 and 11.2 s; three 6, 10 and 14.2 s). A message that waits says so. Cap how many
  chats work at once with **Conversations at once** in [Settings](Settings).
- **When the laptop holds the graphics card back.** A laptop decides how much power its card may draw. After its battery ran flat, an
  HP laptop held a GTX 1660 Ti at 30 W of its 80 W with the charger in, through two restarts, and every model ran 5 to 10 times
  slower. Kairos now says so on the Models page (This computer), and `kairos power` shows the numbers. What cleared it there: the
  original charger plugged in firmly, then a hard reset (shut down, unplug the charger, hold the power button for 15 seconds) and
  turning off the BIOS setting Adaptive Battery Extender (F10 at start-up).

## Will not be built

- **Getting past Google's or Cloudflare's checks in Kairos's browser.** They refuse browsers that a program controls, on purpose.
  Sign in yourself in a normal window instead: see [Stay signed in](Stay-Signed-In).

## Not built yet

- **Installer.** Kairos is built from source and needs an installed Strata for its runtime parts.
- **Voice:** telling voices apart, a wake word while the window is closed, echo cancelling in the terminal.
- **Vault:** secrets for programs (only sites); ready-made tools for particular services.
- **Helpers:** showing what will leave the computer before the first time in a chat; limiting which files a helper may read; a price list fetched from OpenRouter.
- **To-do list:** time or token limits per job; jobs that wait for another job; adding a job from inside a chat.
- **Model library:** running test jobs to compare models; models with terms to accept; renaming or moving a model in use; non-GGUF files.
- **Artifacts:** the preview feeding the library; editing in the panel; a dashboard that refreshes on a schedule by itself.
- **Pictures and video:** joining clips, text or a logo on a picture, batch edits, shipping ffmpeg.
- **Side panel:** dragging files in; more than one browser tab; keeping sign-ins made in a second browser that runs at the same time
  (it works on a copy of the profile).
- **Memory:** skills learned from work (step 3 of [`docs/MEMORY.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/MEMORY.md));
  facts from folders or notes outside Kairos; a backup of the memory.
- **Image generation:** no model with a licence that allows commercial use has been chosen yet.

The full list, with dates, is [`docs/ROADMAP.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/ROADMAP.md).
