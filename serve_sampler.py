"""Serve the local loop audition workspace and librosa analysis API."""

import argparse
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import NamedTemporaryFile
from urllib.parse import parse_qs, unquote, urlsplit

from suggest_loops import analyze_audio, bpm_from_beats, ffmpeg, suggest_loops

ROOT = Path(__file__).resolve().parent
VIDEOS = ROOT / "test_video"
WEB = ROOT / "web"


def videos():
    return sorted(path.name for path in VIDEOS.glob("*.mp4")
                  if path.is_file() and path.resolve().parent == VIDEOS)


@lru_cache(maxsize=4)
def load_analysis(path, modified):
    return analyze_audio(path)


class SamplerHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/api/videos":
            self.send_json(videos())
        elif url.path == "/api/analyze":
            self.analyze(parse_qs(url.query))
        elif url.path.startswith("/audio/"):
            self.serve_audio(unquote(url.path.removeprefix("/audio/")))
        elif url.path.startswith("/media/"):
            name = unquote(url.path.removeprefix("/media/"))
            if name in videos():
                self.serve_file(VIDEOS / name)
            else:
                self.send_error(404)
        elif url.path in {"/", "/style.css", "/app.js", "/youtube.js"}:
            self.serve_file(WEB / ("index.html" if url.path == "/" else url.path[1:]))
        else:
            self.send_error(404)

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path != "/api/videos":
            self.send_error(404)
            return
        host = f"{self.server.server_address[0]}:{self.server.server_port}"
        origin = self.headers.get("Origin")
        if origin and urlsplit(origin).netloc not in {host, f"localhost:{self.server.server_port}"}:
            self.send_json({"error": "Open the sampler locally to import a clip."}, 403)
            return
        content_type = self.headers.get_content_type()
        if content_type not in {"video/mp4", "video/webm"}:
            self.send_json({"error": "Choose an MP4 file or a WebM recording."}, 415)
            return
        name = parse_qs(url.query).get("name", [""])[0]
        if not name or Path(name).name != name or not name.lower().endswith(".mp4") or "\x00" in name:
            self.send_json({"error": "Choose a valid MP4 filename."}, 400)
            return
        name = Path(name).stem + ".mp4"
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 0 < size <= 200 * 1024 * 1024:
            self.send_json({"error": "Choose a clip up to 200 MB."}, 400)
            return
        try:
            VIDEOS.mkdir(exist_ok=True)
            with NamedTemporaryFile(dir=VIDEOS) as upload:
                while size:
                    chunk = self.rfile.read(min(size, 65536))
                    if not chunk:
                        raise ValueError("The upload ended before the whole file arrived.")
                    upload.write(chunk)
                    size -= len(chunk)
                upload.flush()
                probe = subprocess.run(
                    ["ffprobe", "-v", "error", "-show_entries", "format=format_name:stream=codec_type",
                     "-of", "json", upload.name], capture_output=True, check=False, timeout=15,
                )
                if probe.returncode:
                    raise ValueError("FFprobe could not read this clip.")
                media = json.loads(probe.stdout)
                kinds = {stream["codec_type"] for stream in media.get("streams", [])}
                formats = media.get("format", {}).get("format_name", "").split(",")
                expected = "webm" if content_type == "video/webm" else "mp4"
                if expected not in formats or not {"audio", "video"} <= kinds:
                    raise ValueError("The clip must have both video and audio in the expected format.")
                if content_type == "video/webm":
                    with NamedTemporaryFile(dir=VIDEOS, suffix=".mp4") as converted:
                        result = subprocess.run(
                            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", upload.name,
                             "-map", "0:v:0", "-map", "0:a:0", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                             "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                             "-c:a", "aac", "-movflags", "+faststart", converted.name],
                            capture_output=True, timeout=180, check=False,
                        )
                        if result.returncode:
                            raise ValueError("FFmpeg could not convert the recording to MP4.")
                        (VIDEOS / name).hardlink_to(converted.name)
                else:
                    (VIDEOS / name).hardlink_to(upload.name)
        except FileExistsError:
            self.send_json({"error": "A clip with this filename already exists. Rename the file and try again."}, 409)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            self.send_json({"error": str(error)}, 400)
        else:
            self.send_json({"name": name}, 201)

    def send_json(self, data, status=200):
        body = json.dumps(data, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def analyze(self, query):
        name = query.get("video", [""])[0]
        if name not in videos():
            self.send_json({"error": "Choose a video from the library."}, 404)
            return
        try:
            bars = int(query.get("bars", ["4"])[0])
            if bars not in (1, 2, 4, 5, 6, 8):
                raise ValueError("Choose a loop length of 1, 2, 4, 5, 6, or 8 bars.")
            downbeat = float(query["downbeat"][0]) if "downbeat" in query else None
            path = VIDEOS / name
            audio, duration, beats = load_analysis(path, path.stat().st_mtime_ns)
            if downbeat is not None and not 0 <= downbeat < duration:
                raise ValueError("The downbeat must be inside the video.")
            loops, phase = suggest_loops(audio, beats, [bars], 4, downbeat, 3)
            stride = max(1, (len(audio) + 599) // 600)
            waveform = [round(float(abs(audio[i:i + stride]).max()), 4)
                        for i in range(0, len(audio), stride)]
        except (OSError, ValueError) as error:
            self.send_json({"error": str(error)}, 400)
            return
        self.send_json({"duration": duration, "bpm": bpm_from_beats(beats),
                        "beats": beats.tolist(), "loops": loops, "waveform": waveform,
                        "anchored": phase is not None})

    def serve_audio(self, name):
        if name not in videos():
            self.send_json({"error": "Choose a video from the library."}, 404)
            return
        try:
            audio = ffmpeg(
                "-i", str(VIDEOS / name), "-map", "0:a:0", "-ac", "2",
                "-af", "aresample=44100:first_pts=0", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1",
            )
        except (OSError, ValueError) as error:
            self.send_json({"error": str(error)}, 400)
            return
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(audio)))
        self.end_headers()
        try:
            self.wfile.write(audio)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def serve_file(self, path):
        with path.open("rb") as source:
            size = path.stat().st_size
            start, end = 0, size - 1
            requested = self.headers.get("Range")
            if requested:
                match = re.fullmatch(r"bytes=(\d*)-(\d*)", requested)
                if match:
                    left, right = match.groups()
                    if left:
                        start = int(left)
                        end = min(end, int(right)) if right else end
                    elif right:
                        start = max(0, size - int(right))
                    else:
                        start = size
                if not match or start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            self.send_response(206 if requested else 200)
            self.send_header("Content-Type", mimetypes.guess_type(path)[0] or "application/octet-stream")
            self.send_header("Accept-Ranges", "bytes")
            remaining = end - start + 1
            self.send_header("Content-Length", str(remaining))
            if requested:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            source.seek(start)
            try:
                while remaining:
                    chunk = source.read(min(remaining, 64 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if not shutil.which("ffmpeg"):
        parser.exit(1, "FFmpeg is required.\n")
    with ThreadingHTTPServer(("127.0.0.1", args.port), SamplerHandler) as server:
        print(f"Loop sampler at http://127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()
