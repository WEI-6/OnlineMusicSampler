# Loop Sampler

Loop Sampler is a local web app for finding and mixing loops from videos. Load a clip, let librosa suggest loop sections, and audition up to four tracks with independent tempo, volume, envelopes, reverb, and delay.

## Requirements

- **Python 3.12**, the version used to test the project.
- **FFmpeg and FFprobe**, both available on your terminal’s `PATH`. Use a build with H.264 (`libx264`) and AAC encoders if you use the recording-to-MP4 workflow.
- **Desktop Chrome or Edge** for the broadest support, especially for recording a preview and choosing an audio output.

## 1. Install Python and FFmpeg

| System | Installation |
| --- | --- |
| Ubuntu or Debian | Run `sudo apt update` and `sudo apt install ffmpeg`. Install Python 3.12 and its `venv` package (`python3.12-venv` where available) through your distribution or a Python version manager. |
| macOS | With Homebrew, run `brew install python@3.12 ffmpeg`. |
| Windows | Install Python 3.12 from [python.org](https://www.python.org/downloads/) and an [FFmpeg build](https://ffmpeg.org/download.html#build-windows). Add the FFmpeg `bin` folder to your user `Path`, then open a new PowerShell window. |

Confirm that `python3.12 --version` on Linux or macOS, or `py -3.12 --version` on Windows, prints a Python version. Run `ffmpeg -version` and `ffprobe -version` to check the media tools.

## 2. Create the environment and start the server

Clone or download this repository. Open a terminal in the project folder containing `serve_sampler.py` and `requirements.txt`.

### Linux and macOS

```bash
python3.12 -m venv VENV
VENV/bin/python -m pip install -r requirements.txt
VENV/bin/python serve_sampler.py
```

### Windows PowerShell

```powershell
py -3.12 -m venv VENV
.\VENV\Scripts\python.exe -m pip install -r requirements.txt
.\VENV\Scripts\python.exe serve_sampler.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) on the same computer. Keep the terminal open while using the app. Press **Ctrl+C** in the terminal to stop it. On subsequent runs, use only the last command for your system. If port 8000 is in use, append `--port 8001` to the startup command and open [http://127.0.0.1:8001](http://127.0.0.1:8001).

## 3. Try a loop

1. In **Sampler**, choose an MP4 under **Source video** on any track. The app loads MP4s from `test_video/`. You can add files to that folder and refresh, or use **Video preview → Import an original MP4** to add a file with both audio and video.
2. Choose a length and click **Find loops**. The first analysis can take longer while librosa initializes.
3. Select a suggestion, then click **Start loop** in the mixer. Drag the highlighted region or edit **Start (s)** to move the loop. Use the **−** and **+** buttons to zoom. While zoomed in, drag outside the highlighted region or use **Shift + mouse wheel** to pan horizontally.

| Track | Start/Pause | Volume up | Volume down |
| --- | --- | --- | --- |
| 1 · Drums | `Q` | `A` | `Z` |
| 2 · Bass | `W` | `S` | `X` |
| 3 · Chords | `E` | `D` | `C` |
| 4 · Vocals | `R` | `F` | `V` |

Volume keys can be held together and repeat independently. Each step changes the volume by five percentage points. Track playback starts independently.

## YouTube preview and audio output

Paste a YouTube link, YouTube video ID, or public Instagram Reel link into **Video preview** and click **Preview video**. If Instagram does not make a Reel available in the embed, use **Open on Instagram**. Embedding requires an internet connection and a video that allows embedding. The preview uses the YouTube IFrame Player API and requires no API key. Capture and reuse of YouTube content through an API client are subject to [YouTube’s Developer Policies](https://developers.google.com/youtube/terms/developer-policies).

For headphone cueing, set the headphones as your system default for YouTube, then choose a second device under **Mix output** for the sampler. If Chrome hides the device list, click **Enable device access** when shown. The app releases the microphone stream immediately after obtaining permission. **Refresh outputs** rechecks the list after you connect a device.

## Project files

| Path | Purpose |
| --- | --- |
| `serve_sampler.py` | Local server for the website, media library, and analysis API |
| `suggest_loops.py` | FFmpeg extraction and librosa beat, BPM, and loop analysis |
| `web/` | Browser interface and Web Audio mixer |
| `test_video/` | Local MP4 library |
