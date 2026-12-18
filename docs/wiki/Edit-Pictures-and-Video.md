# Edit pictures and video

Resize, crop, rotate and convert pictures; trim, convert and cut stills from videos. These tools use no AI model: ffmpeg does the work.
**Every result is a new file beside the original. Nothing is written over.**

## Before you start

Install ffmpeg once. Kairos finds it on your PATH; it does not ship it.

```powershell
winget install Gyan.FFmpeg
```

Only files in the chat's folder (or the folder you run `kairos` in) are read and written.

## Ask the agent

*"Make a 300 px wide WebP copy of photo.png."* · *"Turn seconds 1 to 3 of clip.mp4 into a GIF."*

The agent uses `media_info`, `image_edit`, `video_edit`, `video_frames` and `audio_extract`. In **Read only** mode it can only look.

## Use the buttons in the window

Press **Ctrl+J**, open **Files**, and choose a picture or video. Under it are buttons: resize, rotate and convert a picture; trim,
resize and convert a video; save stills; save its sound as MP3. Press **Save a copy**. Kairos says which file it saved and that the
original is unchanged.

## Use a terminal

```powershell
kairos media photo.png                          # what it is: size, length, picture size, frame rate
kairos media resize photo.png 1200              # 1200 wide; 1200x800 for both (--fit cover|exact)
kairos media crop photo.png 800 600 100 50      # width height, then x y of the corner
kairos media rotate photo.png 90                # 90, 180 or 270
kairos media flip photo.png horizontal          # or vertical
kairos media convert photo.png webp --quality 80   # png, jpg, webp, mp4, webm, gif
kairos media trim clip.mp4 0:05 0:20
kairos media gif clip.mp4 1 3 --width 480 --fps 12
kairos media frames clip.mp4 --every 5          # or --count 10, or --at 1:05
kairos media sound clip.mp4                     # MP3; --as wav for WAV
kairos media mute clip.mp4
kairos media speed clip.mp4 2
```

Results are named after the original: `photo-edited.webp`, then `photo-edited-2.webp`, and so on.

**Not yet:** joining clips, text or a logo on a picture, editing a whole folder at once, and shipping ffmpeg with Kairos.
