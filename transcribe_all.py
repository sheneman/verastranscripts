#!/usr/bin/env python3
"""
Transcribe all MP4 videos from the videos/ directory using MindRouter STT API.
Outputs verbose JSON transcripts to transcripts_json/ mirroring the video folder structure.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

# Configuration
BASE_DIR = Path(__file__).resolve().parent
VIDEOS_DIR = BASE_DIR / "videos"
TRANSCRIPTS_DIR = BASE_DIR / "transcripts_json"
API_URL = os.environ.get("STT_API_URL", "https://mindrouter.uidaho.edu/v1/audio/transcriptions")
API_KEY = os.environ.get("STT_API_KEY", "")  # Set STT_API_KEY environment variable
MAX_RETRIES = 3
RETRY_DELAY = 10  # seconds between retries


def extract_audio(video_path: Path, output_wav: Path) -> bool:
    """Extract audio from MP4 as 16kHz mono PCM WAV (optimal for Whisper)."""
    cmd = [
        "ffmpeg", "-y", "-i", str(video_path),
        "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1",
        str(output_wav)
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"  ffmpeg error: {result.stderr[-300:]}")
        return False
    return True


def transcribe(audio_path: Path) -> dict:
    """Send audio to MindRouter STT API and return verbose JSON response."""
    import curl_cffi.requests as requests

    with open(audio_path, "rb") as f:
        files = {"file": (audio_path.name, f, "audio/wav")}
        resp = requests.post(
            API_URL,
            headers={"Authorization": f"Bearer {API_KEY}"},
            data={
                "language": "en",
                "response_format": "verbose_json",
            },
            files=files,
            timeout=600,
        )

    if resp.status_code != 200:
        raise Exception(f"API error {resp.status_code}: {resp.text[:500]}")

    return resp.json()


def transcribe_curl(audio_path: Path) -> dict:
    """Fallback: use curl for STT transcription."""
    cmd = [
        "curl", "-s", "-X", "POST", API_URL,
        "-H", f"Authorization: Bearer {API_KEY}",
        "-F", f"file=@{audio_path}",
        "-F", "language=en",
        "-F", "response_format=verbose_json",
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if result.returncode != 0:
        raise Exception(f"curl error: {result.stderr[:500]}")
    data = json.loads(result.stdout)
    if "detail" in data and "error" in data["detail"].lower():
        raise Exception(f"API error: {data['detail']}")
    return data


def process_video(video_path: Path) -> None:
    """Process a single video: extract audio, transcribe, save JSON."""
    rel_path = video_path.relative_to(VIDEOS_DIR)
    output_path = TRANSCRIPTS_DIR / rel_path.with_suffix(".json")

    # Skip if already exists
    if output_path.exists():
        print(f"  SKIP (exists): {rel_path}")
        return

    # Ensure output directory exists
    output_path.parent.mkdir(parents=True, exist_ok=True)

    if not API_KEY:
        print(f"  SKIP: STT_API_KEY not set")
        return

    print(f"  Extracting audio...")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = Path(tmp.name)

    try:
        if not extract_audio(video_path, tmp_path):
            print(f"  FAIL: Could not extract audio from {rel_path}")
            return

        wav_size_mb = tmp_path.stat().st_size / (1024 * 1024)
        print(f"  Audio extracted ({wav_size_mb:.1f} MB), transcribing...")

        # Transcribe with retries
        for attempt in range(1, MAX_RETRIES + 1):
            try:
                result = transcribe_curl(tmp_path)
                break
            except Exception as e:
                print(f"  Attempt {attempt}/{MAX_RETRIES} failed: {e}")
                if attempt < MAX_RETRIES:
                    print(f"  Retrying in {RETRY_DELAY}s...")
                    time.sleep(RETRY_DELAY)
                else:
                    print(f"  FAIL: All {MAX_RETRIES} attempts failed for {rel_path}")
                    return

        # Save transcript
        output_path.write_text(json.dumps(result, indent=2))
        duration = result.get("duration", "unknown")
        segments = len(result.get("segments", []))
        print(f"  DONE: {segments} segments, {duration:.1f}s audio -> {output_path.name}")

    finally:
        # Clean up temp file
        if tmp_path.exists():
            tmp_path.unlink()


def main():
    # Find all MP4 files
    videos = sorted(VIDEOS_DIR.rglob("*.mp4"))
    total = len(videos)
    print(f"Found {total} videos to process\n")

    # Check which ones already have transcripts
    existing = 0
    for v in videos:
        rel = v.relative_to(VIDEOS_DIR)
        out = TRANSCRIPTS_DIR / rel.with_suffix(".json")
        if out.exists():
            existing += 1

    print(f"Already transcribed: {existing}/{total}\n")

    # Process each video
    for i, video_path in enumerate(videos, 1):
        rel_path = video_path.relative_to(VIDEOS_DIR)
        print(f"[{i}/{total}] {rel_path}")
        process_video(video_path)
        print()

    # Summary
    final_count = len(list(TRANSCRIPTS_DIR.rglob("*.json")))
    print(f"Complete. {final_count} JSON transcripts in {TRANSCRIPTS_DIR}")


if __name__ == "__main__":
    main()
