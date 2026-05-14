#!/usr/bin/env python3
"""
Veras Transcripts Web Application
Serves videos, transcripts, and thumbnails with a modern SPA frontend.
"""

import hashlib
import json
import os
from pathlib import Path
from flask import Flask, jsonify, send_file, send_from_directory, stream_with_context, request

BASE_DIR = Path(__file__).parent
VIDEOS_DIR = BASE_DIR / "videos"
TRANSCRIPTS_DIR = BASE_DIR / "transcripts_json"
THUMBNAILS_DIR = BASE_DIR / "thumbnails"
THUMBNAILS_DIR.mkdir(exist_ok=True)

app = Flask(__name__, static_folder=str(BASE_DIR / "static"), static_url_path="")


def get_video_info():
    """Scan all MP4s and return structured video list."""
    videos = []
    for mp4 in sorted(VIDEOS_DIR.rglob("*.mp4")):
        rel = mp4.relative_to(VIDEOS_DIR)
        parts = rel.parts
        category = parts[0] if len(parts) > 1 else "Uncategorized"
        subcategory = parts[1] if len(parts) > 2 else ""

        # Load transcript if available
        transcript_path = TRANSCRIPTS_DIR / rel.with_suffix(".json")
        transcript = None
        duration = None
        if transcript_path.exists():
            with open(transcript_path) as f:
                transcript = json.load(f)
            duration = transcript.get("duration", None)

        # Check thumbnail
        thumb_path = THUMBNAILS_DIR / rel.with_suffix(".jpg")
        has_thumbnail = thumb_path.exists()

        videos.append({
            "id": str(rel),
            "filename": rel.name,
            "name": rel.with_suffix("").name,
            "category": category,
            "subcategory": subcategory,
            "duration": duration,
            "has_transcript": transcript is not None,
            "has_thumbnail": has_thumbnail,
            "text_preview": transcript.get("text", "")[:200] + "..." if transcript and transcript.get("text") else None,
        })
    return videos


@app.route("/")
def index():
    return send_from_directory(str(BASE_DIR / "static"), "index.html")


@app.route("/api/videos")
def api_videos():
    return jsonify(get_video_info())


@app.route("/api/search")
def api_search():
    """Search all transcript texts server-side, return matching segments."""
    query = request.args.get("q", "").strip().lower()
    category = request.args.get("category", "").strip()

    if not query:
        return jsonify([])

    results = []
    for mp4 in sorted(VIDEOS_DIR.rglob("*.mp4")):
        rel = mp4.relative_to(VIDEOS_DIR)
        parts = rel.parts
        cat = parts[0] if len(parts) > 1 else "Uncategorized"
        sub = parts[1] if len(parts) > 2 else ""

        # Apply category filter
        if category and cat != category:
            continue

        transcript_path = TRANSCRIPTS_DIR / rel.with_suffix(".json")
        if not transcript_path.exists():
            continue

        try:
            with open(transcript_path) as f:
                transcript = json.load(f)
        except Exception:
            continue

        snippets = []
        for seg in transcript.get("segments", []):
            if query in seg.get("text", "").lower():
                snippets.append({
                    "start": seg.get("start", 0),
                    "end": seg.get("end", 0),
                    "text": seg.get("text", ""),
                })

        if snippets:
            results.append({
                "video_id": str(rel),
                "name": rel.with_suffix("").name,
                "category": cat,
                "subcategory": sub,
                "snippets": snippets[:10],  # cap at 10 per video
                "match_count": len(snippets),
            })

    return jsonify(results)


@app.route("/api/videos/<path:video_id>")
def api_video_detail(video_id):
    """Get a single video's info and full transcript."""
    rel_path = Path(video_id)
    transcript_path = TRANSCRIPTS_DIR / rel_path.with_suffix(".json")

    data = {
        "id": video_id,
        "has_transcript": transcript_path.exists(),
    }

    if transcript_path.exists():
        with open(transcript_path) as f:
            data["transcript"] = json.load(f)

    return jsonify(data)


@app.route("/api/categories")
def api_categories():
    """Get list of unique categories."""
    categories = {}
    for mp4 in sorted(VIDEOS_DIR.rglob("*.mp4")):
        rel = mp4.relative_to(VIDEOS_DIR)
        parts = rel.parts
        cat = parts[0] if len(parts) > 1 else "Uncategorized"
        sub = parts[1] if len(parts) > 2 else ""
        if cat not in categories:
            categories[cat] = []
        if sub and sub not in categories[cat]:
            categories[cat].append(sub)
    return jsonify(categories)


@app.route("/video/<path:filename>")
def serve_video(filename):
    """Stream video file with range support for seeking."""
    video_path = VIDEOS_DIR / filename
    if not video_path.exists():
        return jsonify({"error": "Video not found"}), 404

    range_header = request.headers.get("Range", "")
    file_size = video_path.stat().st_size

    if range_header:
        # Parse bytes=START-END
        try:
            byte_str = range_header.split("=")[1]
            start_str, _, end_str = byte_str.partition("-")
            start = int(start_str) if start_str else 0
            end = int(end_str) if end_str else file_size - 1
        except (ValueError, IndexError):
            start, end = 0, file_size - 1

        length = end - start + 1
        with open(video_path, "rb") as f:
            f.seek(start)
            data = f.read(length)

        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(length),
            "Content-Type": "video/mp4",
        }
        return app.response_class(
            data, 206,
            headers=headers,
            mimetype="video/mp4",
        )
    else:
        return send_file(str(video_path), mimetype="video/mp4")


@app.route("/thumbnail/<path:filename>")
def serve_thumbnail(filename):
    """Serve pre-generated thumbnail or generate on the fly."""
    rel_path = Path(filename)
    thumb_path = THUMBNAILS_DIR / rel_path.with_suffix(".jpg")

    if thumb_path.exists():
        return send_file(str(thumb_path), mimetype="image/jpeg")

    # Generate on the fly if video exists
    import subprocess
    video_path = VIDEOS_DIR / filename
    if not video_path.exists():
        return jsonify({"error": "Not found"}), 404

    # Try to grab frame at 10% into video
    try:
        result = subprocess.run(
            [
                "ffmpeg", "-y",
                "-ss", "00:00:05",
                "-i", str(video_path),
                "-vframes", "1",
                "-vf", "scale=480:-1",
                "-q:v", "3",
                str(thumb_path),
            ],
            capture_output=True, text=True, timeout=30,
        )
        if thumb_path.exists():
            return send_file(str(thumb_path), mimetype="image/jpeg")
    except Exception:
        pass

    return jsonify({"error": "Thumbnail generation failed"}), 500


@app.route("/generate-thumbnails")
def generate_all_thumbnails():
    """Generate thumbnails for all videos (manual trigger)."""
    import subprocess

    def generate():
        count = 0
        for mp4 in sorted(VIDEOS_DIR.rglob("*.mp4")):
            rel = mp4.relative_to(VIDEOS_DIR)
            thumb_path = THUMBNAILS_DIR / rel.with_suffix(".jpg")
            if thumb_path.exists():
                continue
            thumb_path.parent.mkdir(parents=True, exist_ok=True)
            try:
                subprocess.run(
                    [
                        "ffmpeg", "-y",
                        "-ss", "00:00:05",
                        "-i", str(mp4),
                        "-vframes", "1",
                        "-vf", "scale=480:-1",
                        "-q:v", "3",
                        str(thumb_path),
                    ],
                    capture_output=True, text=True, timeout=30,
                )
                if thumb_path.exists():
                    count += 1
            except Exception:
                pass
            yield f"data:{count}\n"

    return app.response_class(
        stream_with_context(generate()),
        mimetype="text/event-stream",
    )


if __name__ == "__main__":
    port = int(os.environ.get("VERAS_PORT", 9000))
    print(f"Starting Veras Transcripts Web App on http://0.0.0.0:{port}")
    app.run(host="0.0.0.0", port=port, debug=False)
