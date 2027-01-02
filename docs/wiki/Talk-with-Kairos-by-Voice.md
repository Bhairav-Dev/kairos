# Talk with Kairos by voice

Speak to Kairos like to a person in the room. The voice runs entirely on your computer: nothing you say leaves it.

> **Not verified yet:** the voice with a real microphone in the Kairos window. It was tested with a recorded microphone in the window
> and with the terminal. Echo cancelling with speakers (rather than headphones) is not verified either.

## Set it up once

The voice needs a one-time download of about 1.05 GB (the speech engine, speech-to-text and the voices). Every file is checked
against a pinned checksum.

- **In the window:** press **Talk** beside the message box, then **Download** in the voice bar. It can be paused.
- **In a terminal:** `kairos voice setup`

The first time, Windows asks whether Kairos may use the microphone. Allow it once.

## Talk in the window

1. Press **Talk**. A voice bar appears above the message box: listening, hearing, thinking, speaking, and what it heard.
2. Start with its name: *"Kairos, how many files are in this folder?"*. Its name alone gets a "Yes?".
3. Follow up without the name while the conversation is open (30 seconds after the last thing said, by default).
4. To cut in, just speak. "Stop", "wait" or "hold on" stops it and it listens. New words for it stop it and get answered.
5. Say "thanks, that's all" or "bye" to close the conversation.

Code and tables stay in the chat; the voice says they are there.

## Talk in a terminal

`kairos talk` needs ffmpeg and ffplay (`winget install Gyan.FFmpeg`).

```powershell
kairos talk                 # a spoken conversation in this folder's chat; Ctrl+C ends it
kairos talk --mic usb       # pick a microphone by part of its name
kairos talk --file q.wav    # use a recording instead of the microphone
```

With several microphones it asks once and remembers. **Use headphones in the terminal:** it has no echo cancelling, so it could hear itself.

## Change the voice

```powershell
kairos voice                         # what is set up, the voice and its settings
kairos voice voices                  # the voices to choose from
kairos voice set voice NAME
kairos voice set speed 1.1           # 0.8 to 1.3
kairos voice set open 45             # seconds a conversation stays open
kairos voice set replies off         # do not speak replies
kairos voice set thinking off        # off (fastest), low (default) or chat (the chat's own setting)
kairos voice say "Hello"             # hear it; --out hello.wav saves it instead
```

The window's voice bar has the same settings.

## Good to know

- Speech to someone else ("Honey, ...", "Sam, ...") and speech outside a conversation are shown as heard and not answered.
  How it decides: [How the voice knows it is spoken to](How-the-Voice-Listens).
- The speech engine loads on first use (about 5 seconds) and is let go after 10 minutes without use.
- **Not yet:** telling voices apart (so a TV or another person mid-conversation is ignored), a wake word while the window is closed,
  echo cancelling in the terminal.
