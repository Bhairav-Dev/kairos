# Known limits

What is not verified, what is slow, and what is not built yet. Each guide repeats the parts that concern it.

## Not verified

- **Voice with a real microphone in the window.** Tested with a recorded microphone in the window and in the terminal. Echo
  cancelling with speakers is not verified.
- **Online helpers against a real provider.** Tested only with a stand-in provider on the same computer (no key, no money).
  OpenRouter's reported cost follows its documentation and is not verified.
- **Setting up a found model to the end.** Tested up to the question whether to fetch files; a full setup that fetches files was not run.
- **The last two fixes in the installed app.** Media tools with two chats at once, and stills without a frame rate, pass their tests
  but were not tried again in the app.

## Slow

- **The first answer of a new chat, or after the model reloads**, while the model reads Kairos's instructions: 50 to 80 seconds on
  the test laptop (6 GB GTX 1660 Ti). Later answers took 2 to 4 seconds.
- **One chat at a time.** The local model answers one chat at a time; a message that waits behind another chat says so.

## Not built yet

- **Installer.** Kairos is built from source and needs an installed Strata for its runtime parts.
- **Voice:** telling voices apart, a wake word while the window is closed, echo cancelling in the terminal.
- **Vault:** secrets for programs (only sites); ready-made tools for particular services.
- **Helpers:** showing what will leave the computer before the first time in a chat; limiting which files a helper may read; a price list fetched from OpenRouter.
- **To-do list:** time or token limits per job; jobs that wait for another job; adding a job from inside a chat.
- **Model library:** running test jobs to compare models; models with terms to accept; renaming or moving a model in use; non-GGUF files.
- **Artifacts:** the preview feeding the library; editing in the panel; a dashboard that refreshes on a schedule by itself.
- **Pictures and video:** joining clips, text or a logo on a picture, batch edits, shipping ffmpeg.
- **Side panel:** dragging files in; more than one browser tab.
- **Memory for years:** planned; today's memory is modest (see [The agent's tools](Agent-Tools)).
- **Image generation:** no model with a licence that allows commercial use has been chosen yet.

The full list, with dates, is [`docs/ROADMAP.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/ROADMAP.md).
