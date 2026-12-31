# Manage the model library

Keep your models in folders on any drive, let Kairos list them, find more on Hugging Face, and make a found model ready to load.
The window shows the same under **Models > Library**.

In the commands below, `MODEL` is a model's number in the list or part of its name.

## Watch your model folders

```powershell
kairos library folders add D:\Models     # watch a folder
kairos library folders main D:\Models    # downloads go here
kairos library folders drop D:\Models    # stop watching; nothing in it is touched
kairos library                           # every model in your folders
```

Each model shows its size, what it is, and whether the engine runs its type. Models you put there by hand appear too.

- The folders of Ollama and LM Studio are left out.
- A drive that does not answer shows its models as away and slows nothing down.

## Set up a model you found

A model the engine runs, but that is not set up yet, has a **Set up** button. In a terminal:

```powershell
kairos library setup 4
kairos library setup 4 --name "My model"
```

The engine reads the files (family, size, whether it has a picture reader) and plans the setup. With nothing to fetch it starts
at once. When it would fetch model files or a drafter, the sizes, the folder and the time are shown first, and it starts only
after you say yes. When it is ready, load the model on the **Models** page.

> **Not verified end to end:** setup was tested with the real engine up to the "fetch these files?" question, and the refusals for a
> picture reader and a model already set up. A full setup that fetches files was not run.

## Find and download a model

```powershell
kairos library search qwen 35b --engine  # search Hugging Face; --engine shows only types Kairos runs
kairos library show OWNER/NAME           # the versions in a repository, with sizes
kairos library get OWNER/NAME 2          # download version 2 into the main folder (--to FOLDER for another); asks first
kairos downloads                         # how far downloads are; pause, resume, cancel
```

A search sends only the words you typed. A download says its size first and can go on after a stop.

Which models run: the Strata engine supports Qwen4, Qwen3.6, Ornith 1.5, Inkling 2 Mini, Ling 3.2, Flash-Next and fine-tunes of
these. Kairos's own features were tested with Qwen4-35B-A3B. Each model has its own licence: check it before use.

## Rename, move and delete

```powershell
kairos library rename 2 "New name"
kairos library move 2 C:\models          # to another of your folders
kairos library rm 2                      # delete its files
```

- A model that Kairos, or a Strata installed beside it, runs from these files is never renamed, moved or deleted here.
- A move to another drive reads the copy back and compares it before the original goes. Nothing is ever written over.
- A delete lists the files and the size first, and needs a typed yes. The files go to the Recycle Bin when they fit in it;
  otherwise they are deleted for good, and Kairos says so first. `--forever` skips the Recycle Bin.

**Not yet:** running Kairos's own test jobs on a model to compare models, models with terms to accept, renaming or moving a model
that is in use, and files other than GGUF from Hugging Face.
