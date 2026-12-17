# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pymupdf", "mlx-audio", "soundfile", "misaki[en]", "pip"]
# ///
"""Turn a PDF into one narrated mp3 with chapter marks, plus a listen page in tmp/<name>/.

Steps (each reads the previous step's output from the work dir, so they can be re-run alone):
  split   PDF -> parts.json: one part per heading, page numbers / bullet glyphs / [n] markers dropped
  render  parts.json -> parts/NN.wav (Kokoro on MLX), then full.mp3 + starts.json
  page    starts.json -> tmp/<name>/index.html from listen-pdf/template.html

Usage (from the repo root; see .claude/skills/listen-pdf/SKILL.md):
  uv run listen-pdf/listen_pdf.py split  WORK PDF [--chapter-size 16] [--stop-at Footnotes]
  uv run listen-pdf/listen_pdf.py render WORK [--voice bm_george] [--speed 1.0]
  uv run listen-pdf/listen_pdf.py page   WORK NAME --title T --source S --pdf-url URL
"""

import argparse
import json
import re
import subprocess
from html import escape as html_escape
from pathlib import Path

SAMPLE_RATE = 24000
PARAGRAPH_GAP_S = 0.4
MIN_PART_CHARS = 1500  # shorter parts are merged into the next so the chapter list isn't noise


def split(work: Path, pdf: Path, chapter_size: float, stop_at: str | None) -> None:
    import pymupdf

    doc = pymupdf.open(pdf)
    parts: list[dict] = [{"title": "Start", "paras": []}]
    for page in doc:
        # sort=True gives top-to-bottom reading order, so a margin label is read just before
        # the paragraph it sits next to.
        for block in page.get_text("dict", sort=True)["blocks"]:
            lines = block.get("lines", [])
            text = " ".join("".join(s["text"] for s in l["spans"]).strip() for l in lines).strip()
            if not text:
                continue
            size = max(s["size"] for l in lines for s in l["spans"])
            if size >= chapter_size and len(text) < 120:
                if stop_at and text.startswith(stop_at):
                    return _write_parts(work, parts)
                if parts[-1]["paras"] and parts[-1].get("heading_only") is not True:
                    parts.append({"title": text, "paras": []})
                elif len(parts) == 1 and not parts[0]["paras"]:
                    parts[0]["title"] = text
                else:
                    parts[-1]["title"] = text  # consecutive headings: keep the innermost
                continue
            text = re.sub(r"\[\d+\]", "", text)  # footnote markers
            text = text.replace("ŭ", "").replace("­", "")  # bullet glyph, soft hyphens
            text = re.sub(r"(\w)- (\w)", r"\1\2", text)  # words hyphenated across lines
            text = re.sub(r"\s+", " ", text).strip()
            if not text or re.fullmatch(r"\d{1,3}", text):  # page numbers
                continue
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


def render(work: Path, voice: str, speed: float) -> None:
    import numpy as np
    import soundfile as sf
    from mlx_audio.tts.utils import load_model

    parts = json.loads((work / "parts.json").read_text())
    out = work / "parts"
    out.mkdir(exist_ok=True)
    model = load_model("prince-canuma/Kokoro-82M")
    gap = np.zeros(int(SAMPLE_RATE * PARAGRAPH_GAP_S), dtype=np.float32)
    for i, part in enumerate(parts):
        wav = out / f"{i:02d}.wav"
        if wav.exists():  # resumable: delete a wav to re-render that part
            continue
        chunks = []
        for para in part["paras"]:
            for r in model.generate(text=para, voice=voice, speed=speed, lang_code=voice[0]):
                chunks.append(np.asarray(r.audio, dtype=np.float32))
            chunks.append(gap)
        sf.write(wav, np.concatenate(chunks), SAMPLE_RATE)
        print(f"rendered {wav.name} {part['title']}", flush=True)

    # Concatenate the WAVs (not mp3s) so chapter starts are exact sums of durations.
    wavs = sorted(out.glob("*.wav"))
    (out / "list.txt").write_text("".join(f"file '{w.name}'\n" for w in wavs))
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "list.txt",
         "-ac", "1", "-b:a", "48k", "../full.mp3"],
        cwd=out, check=True,
    )  # fmt: skip
    starts, t = [], 0.0
    for w in wavs:
        starts.append(round(t, 1))
        t += sf.info(w).duration
    titles = [p["title"] for p in parts]
    (work / "starts.json").write_text(json.dumps({"titles": titles, "starts": starts, "total": round(t)}))
    print(f"full.mp3: {t / 60:.1f} min, {(work / 'full.mp3').stat().st_size / 1e6:.1f} MB")


def page(work: Path, name: str, title: str, source: str, pdf_url: str, voice: str) -> None:
    meta = json.loads((work / "starts.json").read_text())
    html = (Path(__file__).parent / "template.html").read_text()
    for key, value in {
        "TITLE_JS": json.dumps(title),
        "TITLE": html_escape(title),
        "SOURCE": html_escape(source),
        "PDF_URL": pdf_url,
        "VOICE": voice,
        "AUDIO_URL": f"/listen/tmp-{name.replace('_', '-')}/full.mp3",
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
    r = sub.add_parser("render")
    r.add_argument("work", type=Path)
    r.add_argument("--voice", default="bm_george")
    r.add_argument("--speed", type=float, default=1.0)
    p = sub.add_parser("page")
    p.add_argument("work", type=Path)
    p.add_argument("name", help="tmp/<name>/ page dir; R2 key is tmp-<name with - for _>/full.mp3")
    p.add_argument("--title", required=True)
    p.add_argument("--source", required=True, help="e.g. 'METR, Nov 5 2026.'")
    p.add_argument("--pdf-url", required=True)
    p.add_argument("--voice", default="bm_george")
    a = ap.parse_args()
    if a.cmd == "split":
        split(a.work, a.pdf, a.chapter_size, a.stop_at)
    elif a.cmd == "render":
        render(a.work, a.voice, a.speed)
    else:
        page(a.work, a.name, a.title, a.source, a.pdf_url, a.voice)
