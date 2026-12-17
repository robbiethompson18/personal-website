# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pymupdf", "mlx-audio", "soundfile", "misaki[en]", "pip"]
# ///
"""Turn a PDF into one narrated mp3 with chapter marks, plus a listen page in tmp/<name>/.

Steps (each reads the previous step's output from the work dir, so they can be re-run alone):
  split   PDF -> parts.json: one part per heading, page numbers / bullet glyphs / [n] markers dropped
  render  parts.json -> parts/NN.wav (Kokoro or Qwen3-TTS on MLX, or ElevenLabs), then full.mp3 + starts.json
  page    starts.json -> tmp/<name>/index.html from listen-pdf/template.html

Usage (from the repo root; see .claude/skills/listen-pdf/SKILL.md):
  uv run listen-pdf/listen_pdf.py split  WORK PDF [--chapter-size 16] [--stop-at Footnotes]
                                              [--min-size 11] [--drop RE] [--heading-marker RE]
  uv run listen-pdf/listen_pdf.py render WORK [--engine kokoro|qwen|elevenlabs] [--voice V] [--kbps 48]
  uv run listen-pdf/listen_pdf.py page   WORK NAME --title T --source S --pdf-url URL
"""

import argparse
import json
import os
import re
import subprocess
from html import escape as html_escape
from pathlib import Path

SAMPLE_RATE = 24000
PARAGRAPH_GAP_S = 0.4
MIN_PART_CHARS = 1500  # shorter parts are merged into the next so the chapter list isn't noise


def split(
    work: Path,
    pdf: Path,
    chapter_size: float,
    stop_at: str | None,
    min_size: float,
    drop: str | None,
    heading_marker: str | None,
) -> None:
    import pymupdf

    # Collect blocks first: --heading-marker needs to look one block ahead.
    blocks: list[tuple[str, float]] = []
    for page in pymupdf.open(pdf):
        # sort=True gives top-to-bottom reading order, so a margin label is read just before
        # the paragraph it sits next to.
        for block in page.get_text("dict", sort=True)["blocks"]:
            # Spans under --min-size are footnotes and superscript reference numbers.
            spans = [s for l in block.get("lines", []) for s in l["spans"] if s["size"] >= min_size]
            text = re.sub(r"\s+", " ", " ".join(s["text"] for s in spans)).strip()
            if not text or (drop and re.search(drop, text)):
                continue
            if re.fullmatch(r"\d{1,3}\.?", text):  # page numbers, numbered-paragraph labels
                continue
            blocks.append((text, max(s["size"] for s in spans)))

    parts: list[dict] = [{"title": "Start", "paras": []}]
    for i, (text, size) in enumerate(blocks):
        next_text = blocks[i + 1][0] if i + 1 < len(blocks) else ""
        is_heading = len(text) < 120 and (
            size >= chapter_size or bool(heading_marker and re.match(heading_marker, next_text))
        )
        if is_heading:
            if stop_at and text.startswith(stop_at):
                break
            if parts[-1]["paras"]:
                parts.append({"title": text, "paras": []})
            else:
                parts[-1]["title"] = text  # consecutive headings: keep the innermost
            continue
        if heading_marker and re.match(heading_marker, text):
            continue  # e.g. "Responsive to Request 1" under each heading: not worth hearing
        text = re.sub(r"\[\d+\]", "", text)  # bracketed footnote markers
        text = text.replace("ŭ", "").replace("\u00ad", "")  # bullet glyph, soft hyphens
        text = re.sub(r"(\w)- (\w)", r"\1\2", text)  # words hyphenated across lines
        parts[-1]["paras"].append(text)
    _write_parts(work, parts)


def _write_parts(work: Path, parts: list[dict]) -> None:
    merged: list[dict] = []
    for p in parts:
        if not p["paras"]:
            continue
        if merged and sum(map(len, merged[-1]["paras"])) < MIN_PART_CHARS:
            merged[-1]["paras"] += [p["title"] + "."] + p["paras"]
        else:
            merged.append({"title": p["title"], "paras": [p["title"] + "."] + p["paras"]})
    work.mkdir(parents=True, exist_ok=True)
    (work / "parts.json").write_text(json.dumps(merged, indent=1, ensure_ascii=False))
    for i, p in enumerate(merged):
        print(f"{i:02d} {sum(map(len, p['paras'])):6d} chars  {p['title']}")


# ElevenLabs voices: the same ids and models as listen.js. daniel (turbo) costs 0.2 credits a
# character, robbie (v4) 0.4.
ELEVENLABS_VOICES = {
    "daniel": ("onwK4e9ZLuTAKqWW03F9", "eleven_v4_turbo"),
    "robbie": ("EfrFA7RSfuJqf8o5iHd7", "eleven_v4"),
}
ELEVENLABS_CHUNK_CHARS = 4000  # well under the per-request limit; paragraphs are never split


def _kokoro_part(model, paras: list[str], voice: str, speed: float):
    import numpy as np

    gap = np.zeros(int(SAMPLE_RATE * PARAGRAPH_GAP_S), dtype=np.float32)
    chunks = []
    for para in paras:
        for r in model.generate(text=para, voice=voice, speed=speed, lang_code=voice[0]):
            chunks.append(np.asarray(r.audio, dtype=np.float32))
        chunks.append(gap)
    return np.concatenate(chunks)


QWEN_BASE = "mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16"


def _qwen_part(model, paras: list[str], ref_audio: str, ref_text: str):
    """Qwen3-TTS, cloning one reference clip for every paragraph. Voice *design* would re-invent
    the voice on each call and drift across a long document, so design a clip once, then clone it."""
    import numpy as np

    gap = np.zeros(int(SAMPLE_RATE * PARAGRAPH_GAP_S), dtype=np.float32)
    chunks = []
    for para in paras:
        for r in model.generate(text=para, ref_audio=ref_audio, ref_text=ref_text):
            assert r.sample_rate == SAMPLE_RATE, r.sample_rate
            chunks.append(np.asarray(r.audio, dtype=np.float32).reshape(-1))
        chunks.append(gap)
    return np.concatenate(chunks)


def _elevenlabs_part(paras: list[str], voice: str, tmp: Path) -> Path:
    """Render one part as mp3 requests of ~4k chars, passing neighbouring text so prosody carries
    across request boundaries, then decode the joined mp3s to the part's wav."""
    import urllib.request

    voice_id, model = ELEVENLABS_VOICES[voice]
    groups: list[str] = []
    for para in paras:
        if groups and len(groups[-1]) + len(para) < ELEVENLABS_CHUNK_CHARS:
            groups[-1] += "\n\n" + para
        else:
            groups.append(para)
    mp3s = []
    for j, text in enumerate(groups):
        body = {"text": text, "model_id": model}
        if j:
            body["previous_text"] = groups[j - 1][-1000:]
        if j + 1 < len(groups):
            body["next_text"] = groups[j + 1][:1000]
        req = urllib.request.Request(
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_64",
            data=json.dumps(body).encode(),
            headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "content-type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=300) as res:
            mp3 = tmp.with_suffix(f".{j:02d}.mp3")
            mp3.write_bytes(res.read())
            print(f"  {mp3.name}: {len(text)} chars, {res.headers.get('character-cost')} credits", flush=True)
        mp3s.append(mp3)
    listing = tmp.with_suffix(".txt")
    listing.write_text("".join(f"file '{m.name}'\n" for m in mp3s))
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing.name,
         "-ar", str(SAMPLE_RATE), "-ac", "1", tmp.name],
        cwd=tmp.parent, check=True,
    )  # fmt: skip
    return tmp


def render(
    work: Path, engine: str, voice: str, speed: float, kbps: int, ref_audio: str | None, ref_text: str | None
) -> None:
    import soundfile as sf

    parts = json.loads((work / "parts.json").read_text())
    out = work / "parts"
    out.mkdir(exist_ok=True)
    model = None
    if engine == "kokoro":
        from mlx_audio.tts.utils import load_model

        model = load_model("prince-canuma/Kokoro-82M")
    elif engine == "qwen":
        from mlx_audio.tts.utils import load_model

        model = load_model(QWEN_BASE)
    for i, part in enumerate(parts):
        wav = out / f"{i:02d}.wav"
        if wav.exists():  # resumable: delete a wav to re-render that part
            continue
        if engine == "kokoro":
            sf.write(wav, _kokoro_part(model, part["paras"], voice, speed), SAMPLE_RATE)
        elif engine == "qwen":
            sf.write(wav, _qwen_part(model, part["paras"], ref_audio, ref_text), SAMPLE_RATE)
        else:
            # Render to a temp name so a failed request never leaves a wav that looks finished.
            _elevenlabs_part(part["paras"], voice, out / f"{i:02d}.partial.wav").rename(wav)
        print(f"rendered {wav.name} {part['title']}", flush=True)

    # Concatenate the WAVs (not mp3s) so chapter starts are exact sums of durations.
    wavs = sorted(out.glob("[0-9][0-9].wav"))
    (out / "list.txt").write_text("".join(f"file '{w.name}'\n" for w in wavs))
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "list.txt",
         "-ac", "1", "-b:a", f"{kbps}k", "../full.mp3"],
        cwd=out, check=True,
    )  # fmt: skip
    starts, t = [], 0.0
    for w in wavs:
        starts.append(round(t, 1))
        t += sf.info(w).duration
    titles = [p["title"] for p in parts]
    (work / "starts.json").write_text(json.dumps({"titles": titles, "starts": starts, "total": round(t)}))
    print(f"full.mp3: {t / 60:.1f} min, {(work / 'full.mp3').stat().st_size / 1e6:.1f} MB")


def page(work: Path, name: str, title: str, source: str, pdf_url: str, voice: str, audio_url: str | None) -> None:
    meta = json.loads((work / "starts.json").read_text())
    html = (Path(__file__).parent / "template.html").read_text()
    for key, value in {
        "TITLE_JS": json.dumps(title),
        "TITLE": html_escape(title),
        "SOURCE": html_escape(source),
        "PDF_URL": pdf_url,
        "VOICE": voice,
        "AUDIO_URL": audio_url or f"/listen/tmp-{name.replace('_', '-')}/full.mp3",
        "STORAGE_KEY": f"listen:{name}:t",
        "PARTS_JSON": json.dumps([{"title": t, "start": s} for t, s in zip(meta["titles"], meta["starts"])], ensure_ascii=False),
        "TOTAL": str(meta["total"]),
    }.items():
        html = html.replace("{{" + key + "}}", value)
    dest = Path("tmp") / name / "index.html"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html)
    print(dest)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("split")
    s.add_argument("work", type=Path)
    s.add_argument("pdf", type=Path)
    s.add_argument("--chapter-size", type=float, default=16, help="min font size (pt) of a chapter heading")
    s.add_argument("--stop-at", help="heading where narration stops, e.g. Footnotes")
    s.add_argument("--min-size", type=float, default=0, help="drop spans smaller than this (footnotes)")
    s.add_argument("--drop", help="regex; drop blocks matching it (page headers, Bates stamps)")
    s.add_argument("--heading-marker", help="regex; a block followed by a match is a chapter heading")
    r = sub.add_parser("render")
    r.add_argument("work", type=Path)
    r.add_argument("--engine", choices=["kokoro", "qwen", "elevenlabs"], default="kokoro")
    r.add_argument("--voice", help="kokoro: bm_george (default); elevenlabs: daniel (default) or robbie")
    r.add_argument("--speed", type=float, default=1.0, help="kokoro only")
    r.add_argument("--ref-audio", help="qwen: wav whose voice to clone for every paragraph")
    r.add_argument("--ref-text", help="qwen: exact transcript of --ref-audio")
    r.add_argument("--kbps", type=int, default=48, help="full.mp3 bitrate; 32 keeps ~100 min under 25 MiB")
    p = sub.add_parser("page")
    p.add_argument("work", type=Path)
    p.add_argument("name", help="tmp/<name>/ page dir; R2 key is tmp-<name with - for _>/full.mp3")
    p.add_argument("--title", required=True)
    p.add_argument("--source", required=True, help="e.g. 'METR, Nov 5 2026.'")
    p.add_argument("--pdf-url", required=True)
    p.add_argument("--voice", default="Kokoro (local TTS), voice bm_george", help="credit line: Read by <this>.")
    p.add_argument("--audio-url", help="default /listen/tmp-<name>/full.mp3 (R2); /tmp/<name>/full.mp3 if committed")
    a = ap.parse_args()
    if a.cmd == "split":
        split(a.work, a.pdf, a.chapter_size, a.stop_at, a.min_size, a.drop, a.heading_marker)
    elif a.cmd == "render":
        render(a.work, a.engine, a.voice or ('bm_george' if a.engine == 'kokoro' else 'daniel'), a.speed, a.kbps, a.ref_audio, a.ref_text)
    else:
        page(a.work, a.name, a.title, a.source, a.pdf_url, a.voice, a.audio_url)
