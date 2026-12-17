# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pymupdf", "mlx-audio", "soundfile", "misaki[en]", "pip"]
# ///
"""Turn a PDF or a text file into one narrated mp3 with chapter marks, plus a listen page in tmp/<name>/.

Steps (each reads the previous step's output from the work dir, so they can be re-run alone):
  split   PDF -> parts.json: one part per heading, page numbers / bullet glyphs / [n] markers dropped
  text    markdown or plain text -> parts.json: one part per heading
  render  parts.json -> parts/NN.wav (OpenAI or ElevenLabs over the API, Kokoro or Qwen3-TTS on MLX),
          then full.mp3 + starts.json
  check   transcribe the rendered audio back and compare it with the text (OpenAI)
  upload  full.mp3 -> the R2 bucket, at tmp-<name>/full.mp3
  page    starts.json -> tmp/<name>/index.html from listen-page/template.html, and an entry in
          audio/pages.json, from which audio/index.html (rwmt.me/audio/) is rebuilt
  index   rebuild audio/index.html from audio/pages.json

Usage (from the repo root; see .claude/skills/listen-page/SKILL.md):
  uv run listen-page/listen_page.py split  WORK PDF [--chapter-size 16] [--stop-at Footnotes]
                                              [--min-size 11] [--drop RE] [--heading-marker RE]
  uv run listen-page/listen_page.py text   WORK FILE [--level 2]
  uv run listen-page/listen_page.py render WORK [--engine openai|elevenlabs|kokoro|qwen] [--voice V] [--kbps 64]
  uv run listen-page/listen_page.py check  WORK
  uv run listen-page/listen_page.py upload WORK NAME
  uv run listen-page/listen_page.py page   WORK NAME --title T --source S --source-url URL
"""

import argparse
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html import escape as html_escape
from pathlib import Path

SAMPLE_RATE = 24000
PARAGRAPH_GAP_S = 0.4
MIN_PART_CHARS = 1500  # shorter parts are merged into the next so the chapter list isn't noise
BUCKET = "personal-website-listen"  # binding LISTEN in wrangler.jsonc; the Worker serves it at /listen/
SITE = "https://rwmt.me"
PAGES = Path("audio/pages.json")  # one entry per listen page; audio/index.html is built from it


def r2_key(name: str) -> str:
    return f"tmp-{name.replace('_', '-')}/full.mp3"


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


def _plain(markdown: str) -> str:
    """One block of markdown as a narrator would say it."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", markdown)  # images
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)  # links: keep the label
    text = re.sub(r"\s*\[\.\.\.\]", ",", text)  # an elision is a pause
    text = re.sub(r"[*`]|(?<!\w)_|_(?!\w)", "", text)  # emphasis marks, but not snake_case
    text = re.sub(r"^(?:[-+] |#+ )", "", text)
    return re.sub(r"\s+", " ", text).strip()


def text_parts(work: Path, source: Path, level: int) -> None:
    """Markdown or plain text -> parts.json. A heading of depth <= level starts a chapter; a deeper
    one is read as a line. Blockquotes are read as "Quote. ... End quote."; tables and HTML
    comments are dropped."""
    raw = re.sub(r"<!--.*?-->", "", source.read_text(), flags=re.DOTALL)
    raw = re.sub(r"\A---\n.*?\n---\n", "", raw, flags=re.DOTALL)  # frontmatter
    parts: list[dict] = [{"title": "Start", "paras": []}]
    for block in re.split(r"\n\s*\n", raw):
        lines = [line.strip() for line in block.strip().splitlines()]
        if not lines or all(line.startswith("|") for line in lines):
            continue
        heading = re.fullmatch(r"(#{1,6})\s+(.*)", lines[0]) if len(lines) == 1 else None
        if heading and len(heading.group(1)) <= level:
            title = _plain(heading.group(2))
            if parts[-1]["paras"]:
                parts.append({"title": title, "paras": []})
            else:
                parts[-1]["title"] = title
            continue
        if all(line.startswith(">") for line in lines):
            text = "Quote. " + _plain(" ".join(line.lstrip("> ") for line in lines)) + " End quote."
        else:
            text = _plain(" ".join(lines))
            if heading:
                text = text.rstrip(".") + "."  # a stop gets a heading its pause
        if text:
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


OPENAI_TTS_MODEL = "gpt-4o-mini-tts"
OPENAI_TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe"
OPENAI_CHUNK_CHARS = 2400  # the speech model takes 2000 tokens a request; this stays well under
OPENAI_INSTRUCTIONS = (
    "You are narrating a nonfiction document for someone listening on a walk. Calm, clear and steady, like a good "
    "audiobook narrator. When a passage begins with 'Quote.' read the quoted words a little more deliberately and "
    "return to your normal tone after 'End quote.' Do not rush lists of names or numbers."
)


def _openai(path: str, body: bytes, content_type: str) -> bytes:
    request = urllib.request.Request(
        f"https://api.openai.com/v1/{path}",
        data=body,
        headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}", "Content-Type": content_type},
    )
    for attempt in range(5):
        try:
            with urllib.request.urlopen(request, timeout=300) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            detail = error.read().decode()[:300]
            if error.code not in (429, 500, 502, 503) or attempt == 4:
                raise RuntimeError(f"OpenAI {path}: HTTP {error.code} {detail}") from error
    raise AssertionError("unreachable")


def _fit(para: str, limit: int) -> list[str]:
    """A paragraph too long for one request, cut at sentence ends."""
    pieces = [""]
    for sentence in re.split(r"(?<=[.!?]) ", para):
        if pieces[-1] and len(pieces[-1]) + len(sentence) + 1 > limit:
            pieces.append("")
        pieces[-1] = f"{pieces[-1]} {sentence}".strip()
    return pieces


def _openai_part(paras: list[str], voice: str, tmp: Path) -> Path:
    """Render one part as requests of whole paragraphs. Each request's text and audio stay in
    parts/ as NN.reqMM.txt and .wav, which is what `check` transcribes back."""
    stem = tmp.name.split(".")[0]
    groups: list[str] = []
    for piece in (piece for para in paras for piece in _fit(para, OPENAI_CHUNK_CHARS)):
        if groups and len(groups[-1]) + len(piece) < OPENAI_CHUNK_CHARS:
            groups[-1] += "\n\n" + piece
        else:
            groups.append(piece)
    wavs = []
    for j, text in enumerate(groups):
        wav = tmp.with_name(f"{stem}.req{j:02d}.wav")
        wav.with_suffix(".txt").write_text(text)
        body = {"model": OPENAI_TTS_MODEL, "voice": voice, "input": text, "instructions": OPENAI_INSTRUCTIONS}
        wav.write_bytes(_openai("audio/speech", json.dumps(body | {"response_format": "wav"}).encode(), "application/json"))
        wavs.append(wav)
    listing = tmp.with_suffix(".txt")
    listing.write_text("".join(f"file '{w.name}'\n" for w in wavs))
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing.name,
         "-ar", str(SAMPLE_RATE), "-ac", "1", tmp.name],
        cwd=tmp.parent, check=True,
    )  # fmt: skip
    listing.unlink()
    return tmp


VOICE_CREDIT = {
    "openai": "OpenAI {model}, voice {voice}",
    "elevenlabs": "ElevenLabs, voice {voice}",
    "kokoro": "Kokoro (local TTS), voice {voice}",
    "qwen": "Qwen3-TTS (local), cloned narrator voice",
}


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

    def render_part(i: int) -> None:
        part, wav = parts[i], out / f"{i:02d}.wav"
        if wav.exists():  # resumable: delete a wav to re-render that part
            return
        if engine == "kokoro":
            sf.write(wav, _kokoro_part(model, part["paras"], voice, speed), SAMPLE_RATE)
        elif engine == "qwen":
            sf.write(wav, _qwen_part(model, part["paras"], ref_audio, ref_text), SAMPLE_RATE)
        else:
            # Render to a temp name so a failed request never leaves a wav that looks finished.
            api_part = _openai_part if engine == "openai" else _elevenlabs_part
            api_part(part["paras"], voice, out / f"{i:02d}.partial.wav").rename(wav)
        print(f"rendered {wav.name} {part['title']}", flush=True)

    # OpenAI takes the parts side by side. ElevenLabs stays in order (its plan caps concurrency),
    # and the local models hold one GPU.
    with ThreadPoolExecutor(max_workers=16 if engine == "openai" else 1) as pool:
        list(pool.map(render_part, range(len(parts))))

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
    credit = VOICE_CREDIT[engine].format(model=OPENAI_TTS_MODEL, voice=voice)
    (work / "starts.json").write_text(json.dumps({"titles": titles, "starts": starts, "total": round(t), "voice": credit}))
    print(f"full.mp3: {t / 60:.1f} min, {(work / 'full.mp3').stat().st_size / 1e6:.1f} MB")


def check(work: Path) -> None:
    """Transcribe each OpenAI request's audio back and compare it with the text it was given.
    The speech model now and then skips or repeats a sentence; this is what catches it."""
    import difflib

    def words(text: str) -> list[str]:
        return re.findall(r"[a-z0-9]+", text.lower())

    def heard(wav: Path) -> str:
        mp3 = subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-i", str(wav), "-ac", "1", "-b:a", "32k", "-f", "mp3", "-"],
            capture_output=True, check=True,
        ).stdout  # fmt: skip
        boundary = "listenpdfboundary"
        fields = {"model": OPENAI_TRANSCRIBE_MODEL, "response_format": "json"}
        body = b"".join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode()
        body += mp3 + f"\r\n--{boundary}--\r\n".encode()
        text = json.loads(_openai("audio/transcriptions", body, f"multipart/form-data; boundary={boundary}"))["text"]
        wav.with_suffix(".heard.txt").write_text(text)
        return text

    wavs = sorted((work / "parts").glob("*.req*.wav"))
    assert wavs, "nothing to check: `check` reads the per-request files that --engine openai leaves in parts/"
    with ThreadPoolExecutor(max_workers=16) as pool:
        transcripts = list(pool.map(heard, wavs))
    low = 0
    for wav, transcript in zip(wavs, transcripts):
        want, got = words(wav.with_suffix(".txt").read_text()), words(transcript)
        ratio = difflib.SequenceMatcher(None, want, got, autojunk=False).ratio()
        low += ratio < 0.9
        print(f"{wav.name}  {len(want):5d} words  {ratio:.3f}{'' if ratio >= 0.9 else '  <-- listen to this one'}")
    print(f"{len(wavs)} requests checked, {low} under 0.9")


def _served(key: str) -> int | None:
    """Size of the object the site serves at /listen/<key>, or None if there is none."""
    request = urllib.request.Request(f"{SITE}/listen/{key}", headers={"Range": "bytes=0-0"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return int(response.headers["Content-Range"].split("/")[1])
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise


def upload(work: Path, name: str) -> None:
    key, mp3 = r2_key(name), work / "full.mp3"
    # The Worker serves /listen/ as immutable for a year, so a second upload to a key never reaches
    # a phone that already played the first.
    assert _served(key) is None, f"{key} already exists. A redo goes under a new name, e.g. {name}_v2."
    subprocess.run(
        ["npx", "wrangler", "r2", "object", "put", f"{BUCKET}/{key}", "--file", str(mp3), "--content-type", "audio/mpeg", "--remote"],
        check=True, stdout=subprocess.DEVNULL,
    )  # fmt: skip
    assert _served(key) == mp3.stat().st_size, f"{SITE}/listen/{key} does not serve the uploaded file"
    print(f"{SITE}/listen/{key}")


def page(work: Path, name: str, title: str, source: str, source_url: str, link_label: str, voice: str | None) -> None:
    meta = json.loads((work / "starts.json").read_text())
    voice = voice or meta.get("voice") or "Kokoro (local TTS), voice bm_george"
    html = (Path(__file__).parent / "template.html").read_text()
    for key, value in {
        "TITLE_JS": json.dumps(title),
        "TITLE": html_escape(title),
        "SOURCE": html_escape(source),
        "SOURCE_URL": source_url,
        "LINK_LABEL": html_escape(link_label),
        "VOICE": html_escape(voice),
        "AUDIO_URL": f"/listen/{r2_key(name)}",
        "STORAGE_KEY": f"listen:{name}:t",
        "PARTS_JSON": json.dumps([{"title": t, "start": s} for t, s in zip(meta["titles"], meta["starts"])], ensure_ascii=False),
        "TOTAL": str(meta["total"]),
    }.items():
        html = html.replace("{{" + key + "}}", value)
    dest = Path("tmp") / name / "index.html"
    assert not dest.exists(), f"{dest} exists. A redo goes under a new name; delete the old page only if Robbie says so."
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html)
    pages = json.loads(PAGES.read_text())
    pages.append(
        {"name": name, "title": title, "source": source, "url": source_url, "voice": voice, "seconds": meta["total"], "added": date.today().isoformat()}
    )
    PAGES.write_text(json.dumps(pages, indent=2, ensure_ascii=False) + "\n")
    index()
    print(dest)


INDEX_HTML = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Things read aloud</title>
    <style>
      body { background: #111; color: #ddd; font: 17px/1.4 -apple-system, system-ui, sans-serif; margin: 0 auto; max-width: 640px; padding: 16px; }
      a { color: #9cf; text-decoration: none; }
      li { padding: 10px 4px; border-bottom: 1px solid #222; list-style: none; }
      ul { padding: 0; }
      small { color: #888; display: block; }
    </style>
  </head>
  <body>
    <h2>Things read aloud</h2>
    <small>Other people's documents, narrated by a machine so I can listen on a walk. Newest first. Made by listen-page.</small>
    <ul>
ROWS
    </ul>
  </body>
</html>
"""


def index() -> None:
    """audio/index.html (rwmt.me/audio/): every listen page, newest first."""
    rows = []
    pages = json.loads(PAGES.read_text())
    for _, entry in sorted(enumerate(pages), key=lambda item: (item[1]["added"], item[0]), reverse=True):
        minutes = round(entry["seconds"] / 60)
        length = f"{minutes // 60}h {minutes % 60:02d}m" if minutes >= 60 else f"{minutes} min"
        detail = " &middot; ".join(html_escape(x) for x in (length, entry["source"], entry["voice"], "added " + entry["added"], entry.get("note")) if x)
        rows.append(f'      <li><a href="/tmp/{entry["name"]}/">{html_escape(entry["title"])}</a><small>{detail}</small></li>')
    PAGES.with_name("index.html").write_text(INDEX_HTML.replace("ROWS", "\n".join(rows)))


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
    r.add_argument("--engine", choices=["openai", "elevenlabs", "kokoro", "qwen"], default="openai")
    r.add_argument("--voice", help="openai: cedar (default); kokoro: bm_george (default); elevenlabs: daniel (default) or robbie")
    r.add_argument("--speed", type=float, default=1.0, help="kokoro only")
    r.add_argument("--ref-audio", help="qwen: wav whose voice to clone for every paragraph")
    r.add_argument("--ref-text", help="qwen: exact transcript of --ref-audio")
    r.add_argument("--kbps", type=int, default=64, help="full.mp3 bitrate (about 29 MB an hour at 64)")
    t = sub.add_parser("text")
    t.add_argument("work", type=Path)
    t.add_argument("source", type=Path, help="markdown or plain text")
    t.add_argument("--level", type=int, default=2, help="headings of this depth or shallower start a chapter")
    c = sub.add_parser("check")
    c.add_argument("work", type=Path)
    u = sub.add_parser("upload")
    u.add_argument("work", type=Path)
    u.add_argument("name", help="the page name; the R2 key is tmp-<name with - for _>/full.mp3")
    sub.add_parser("index")
    p = sub.add_parser("page")
    p.add_argument("work", type=Path)
    p.add_argument("name", help="tmp/<name>/ page dir; R2 key is tmp-<name with - for _>/full.mp3")
    p.add_argument("--title", required=True)
    p.add_argument("--source", required=True, help="e.g. 'METR, Nov 5 2026.'")
    p.add_argument("--source-url", "--pdf-url", required=True, help="where the original is")
    p.add_argument("--link-label", default="PDF", help="text of the link to --source-url")
    p.add_argument("--voice", help="credit line: Read by <this>. Default: what render recorded.")
    a = ap.parse_args()
    if a.cmd == "split":
        split(a.work, a.pdf, a.chapter_size, a.stop_at, a.min_size, a.drop, a.heading_marker)
    elif a.cmd == "text":
        text_parts(a.work, a.source, a.level)
    elif a.cmd == "render":
        default_voice = {"openai": "cedar", "kokoro": "bm_george", "elevenlabs": "daniel", "qwen": ""}[a.engine]
        render(a.work, a.engine, a.voice or default_voice, a.speed, a.kbps, a.ref_audio, a.ref_text)
    elif a.cmd == "check":
        check(a.work)
    elif a.cmd == "upload":
        upload(a.work, a.name)
    elif a.cmd == "index":
        index()
    else:
        page(a.work, a.name, a.title, a.source, a.source_url, a.link_label, a.voice)
