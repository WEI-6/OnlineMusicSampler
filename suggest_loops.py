"""Suggest loop regions in the first audio track of a local video."""

import argparse
import json
from pathlib import Path
import subprocess

import librosa
import numpy as np


SAMPLE_RATE = 22050
HOP_LENGTH = 256


def ffmpeg(*arguments):
    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", *arguments],
        capture_output=True,
        check=False,
    )
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip())
    return result.stdout


def analyze_audio(video):
    raw_audio = ffmpeg(
        "-i", str(video), "-map", "0:a:0", "-ac", "1",
        "-af", f"aresample={SAMPLE_RATE}:first_pts=0", "-f", "f32le", "pipe:1",
    )
    audio = np.frombuffer(raw_audio, dtype="<f4")
    if not audio.size:
        raise ValueError("The video has no decodable audio samples.")

    onset = librosa.onset.onset_strength(y=audio, sr=SAMPLE_RATE, hop_length=HOP_LENGTH)
    _, frames = librosa.beat.beat_track(
        onset_envelope=onset, sr=SAMPLE_RATE, hop_length=HOP_LENGTH, trim=False,
    )
    duration = len(audio) / SAMPLE_RATE
    times = librosa.frames_to_time(frames, sr=SAMPLE_RATE, hop_length=HOP_LENGTH)
    return audio, duration, times[times < duration]


def bpm_from_beats(beats):
    if len(beats) < 3:
        return None
    return round(float(60 / np.median(np.diff(beats))), 2)


def beat_profiles(audio, beats):
    """Represent each beat by its spectrum at four positions within the beat."""
    mel = librosa.feature.melspectrogram(
        y=audio, sr=SAMPLE_RATE, hop_length=HOP_LENGTH, n_mels=24,
    )
    log_mel = librosa.power_to_db(mel, ref=np.max)
    profiles = []
    for start, end in zip(beats[:-1], beats[1:]):
        edges = np.linspace(start, end, 5) * SAMPLE_RATE / HOP_LENGTH
        frames = np.clip(edges.astype(int), 0, mel.shape[1] - 1)
        profile = [
            log_mel[:, left:max(left + 1, right)].mean(axis=1)
            for left, right in zip(frames[:-1], frames[1:])
        ]
        profiles.append(np.concatenate(profile))
    return np.asarray(profiles)


def suggest_loops(audio, beats, bars, beats_per_bar, downbeat, count):
    phase = None
    if downbeat is not None:
        if len(beats) < 3:
            raise ValueError("Too few beats were detected to anchor a grid.")
        anchor = int(np.argmin(np.abs(beats - downbeat)))
        period = float(np.median(np.diff(beats)))
        if abs(beats[anchor] - downbeat) > 0.45 * period:
            raise ValueError("The downbeat is far from the detected grid. Choose a nearby beat or leave it blank.")
        phase = anchor % beats_per_bar
        beats = beats.copy()
        beats[anchor] = downbeat

    if len(beats) <= min(bars) * beats_per_bar:
        return [], phase

    profiles = beat_profiles(audio, beats)
    first = phase if phase is not None else 0
    step = beats_per_bar if phase is not None else 1
    candidates = []
    for length in bars:
        beat_count = length * beats_per_bar
        for start in range(first, len(beats) - beat_count, step):
            end = start + beat_count
            intervals = np.diff(beats[start:end + 1])
            period = float(np.median(intervals))
            timing_error = float(np.mean(np.abs(intervals - period)) / period)

            # Compare with a neighboring bar at the same beat phase. A one-bar
            # loop at the end of the grid must not receive a perfect self-match.
            pattern = profiles[start:start + beats_per_bar]
            if end + beats_per_bar <= len(profiles):
                compare = end
            elif length > 1:
                compare = end - beats_per_bar
            elif start >= beats_per_bar:
                compare = start - beats_per_bar
            else:
                compare = None
            difference = .25
            if compare is not None:
                neighbor = profiles[compare:compare + beats_per_bar]
                difference = float(np.mean(np.abs(pattern - neighbor)) / 80)
            quiet = float(np.mean(pattern) < -65)
            score = 1 / (1 + 4 * timing_error + 2 * difference + quiet)
            candidates.append({
                "start": float(beats[start]), "end": float(beats[end]),
                "bars": length, "bpm": round(60 / period, 2), "score": score,
            })

    selected = []
    for candidate in sorted(candidates, key=lambda item: item["score"], reverse=True):
        duration = candidate["end"] - candidate["start"]
        overlaps = (
            min(candidate["end"], other["end"]) - max(candidate["start"], other["start"])
            > 0.5 * min(duration, other["end"] - other["start"])
            for other in selected
        )
        if not any(overlaps):
            selected.append(candidate)
        if len(selected) >= count:
            break
    return selected, phase


def export_previews(video, regions, folder):
    folder.mkdir(parents=True, exist_ok=True)
    for region in regions:
        start, end = region["start"], region["end"]
        path = folder / f"{video.stem}_{start:.3f}-{end:.3f}.wav"
        ffmpeg(
            "-n", "-i", str(video), "-map", "0:a:0", "-af",
            f"aresample=first_pts=0,atrim=start={start:.9f}:end={end:.9f},asetpts=PTS-STARTPTS",
            "-c:a", "pcm_s16le", str(path),
        )
        region["preview"] = str(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--bars", type=int, nargs="+", default=[2, 4, 8])
    parser.add_argument("--beats-per-bar", type=int, default=4)
    parser.add_argument("--count", type=int, default=3)
    parser.add_argument("--downbeat", type=float, help="Timestamp of a known bar start, in seconds")
    parser.add_argument("--start", type=float, help="Manual loop start, in seconds")
    parser.add_argument("--end", type=float, help="Manual loop end, in seconds")
    parser.add_argument("--preview-dir", type=Path, help="Export the selected regions as WAV files")
    args = parser.parse_args()
    if min(args.bars) < 1 or args.beats_per_bar < 1 or args.count < 1:
        parser.error("--bars, --beats-per-bar, and --count must be positive.")
    manual = args.start is not None or args.end is not None
    if manual and (args.start is None or args.end is None):
        parser.error("Give both --start and --end for manual selection.")
    if manual and args.downbeat is not None:
        parser.error("Use --downbeat for suggestions or --start and --end for manual selection.")

    try:
        audio, duration, beats = analyze_audio(args.video)
        if manual:
            if not 0 <= args.start < args.end <= duration:
                raise ValueError(f"The manual region must fit within {duration:.3f} seconds.")
            inside = beats[(beats >= args.start) & (beats <= args.end)]
            loops = [{"start": args.start, "end": args.end, "bpm": bpm_from_beats(inside)}]
            alignment = "manual"
        else:
            if args.downbeat is not None and not 0 <= args.downbeat < duration:
                raise ValueError(f"The downbeat must fit within {duration:.3f} seconds.")
            loops, phase = suggest_loops(
                audio, beats, args.bars, args.beats_per_bar, args.downbeat, args.count,
            )
            alignment = "anchored_to_downbeat" if phase is not None else "downbeats_unverified"

        if args.preview_dir is not None:
            export_previews(args.video, loops, args.preview_dir)
    except (OSError, ValueError) as error:
        parser.exit(1, f"error: {error}\n")

    print(json.dumps({
        "video": str(args.video), "duration": round(duration, 6),
        "bpm": bpm_from_beats(beats), "alignment": alignment,
        "beat_times": [round(float(beat), 6) for beat in beats], "loops": loops,
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
