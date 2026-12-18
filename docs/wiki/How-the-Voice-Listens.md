# How the voice knows it is spoken to

A microphone hears everything: you, the TV, someone else in the room, and Kairos's own voice. Kairos decides what is meant for it the
way a person in the room would, with a few plain rules. It does not ask the model. That keeps it fast (nothing waits on the model)
and leaves the chat's memory of the conversation undisturbed.

## The rules

1. **Its name starts a conversation.** "Kairos, ..." or "... Kairos?". Speech recognisers hear the name a few ways ("Kyros",
   "Cairos", "Kai Ross" and the like); those count too. The name alone gets a "Yes?".
2. **An open conversation needs no name.** After Kairos spoke or was spoken to, the conversation stays open (30 seconds by default),
   so a follow-up is for it.
3. **Words to someone else are not for it.** "Honey, ...", "Hey Sam, ..." are shown as heard and not answered, even in an open conversation.
4. **Listening sounds are not interruptions.** "Mm-hm", "yeah", "okay" while it talks: it goes on.
5. **Stop words stop it.** "Stop", "wait", "hold on" (or a single word) while it talks: it stops and listens, and sends nothing.
6. **New words for it interrupt.** Speak over it with something new: its voice drops at once, and it answers the new words.
7. **Its own voice is not you.** Words that match what it is saying right now are left alone. The window also opens the microphone
   with echo cancelling; the terminal does not, so use headphones there.
8. **Goodbyes close the conversation.** "Thanks, that's all", "bye": answered, then closed.

Anything else is not for it: shown as heard, and not answered.

## Why not let the model decide?

Asking the model "was that for you?" for every sound would make each answer wait on the model and fill the chat with things not
meant for it. Rules are instant and predictable. The cost: unclear cases are decided by rule, not judgement. The model's own
judgement for those cases is on the list of things not done yet.

## What runs where

All on your computer, in a worker thread of the host: Silero VAD finds speech, NVIDIA Parakeet v3 turns it into text, and Kokoro
v1.0 speaks the reply, sentence by sentence while it is written. Kokoro needs words turned into sounds; Kairos does that with its
own code, so no GPL phonemizer is needed. The parts are listed in [Credits and licences](Credits-and-Licences).

## Measured in a test

With a recorded microphone in the window: "Stop." cut a long answer about 1.6 seconds after it was said; "Honey did you feed the dog?"
was ignored; a follow-up with no name in an open conversation was answered; speech started about 2.7 seconds after the answer
started to appear. With a real microphone in the window this is **not verified yet**.

**Not yet:** telling voices apart (a voice print would let it ignore a TV or another person even mid-conversation), a wake word while
the window is closed, echo cancelling in the terminal, and the model's own judgement for unclear cases.
