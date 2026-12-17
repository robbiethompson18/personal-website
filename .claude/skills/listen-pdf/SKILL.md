---
name: listen-pdf
description:
  Turn a PDF (a lab risk report, a METR assessment, a paper) into a temporary narrated "listen page"
  at rwmt.me/tmp/<name>/ so Robbie can listen on his phone, then text him the link. Use when Robbie
  asks for a "listen page", "listenable version", "read it aloud", "audio version" or "put it on my
  website so I can listen" for a document that isn't one of his posts.
---

# Listen pages for PDFs

A listen page is one mp3 of the whole document plus a tappable chapter list, ±30s, speed and
lock-screen controls, at `https://rwmt.me/tmp/<name>/`. It's `noindex` and linked from nowhere:
Robbie only reaches it from the link you text him. It's for other people's documents. His own posts
get the Listen button instead (`npm run listen`, see `CLAUDE.md`).

Narration is local and free: Kokoro-82M on Apple MLX (`mlx-audio`), voice `bm_george` (British
male). An ~80-page PDF takes about 7 minutes on an M-series Mac and gives about 3 hours of audio.
Don't use ElevenLabs for these unless Robbie asks: a 50-page report is about 80k characters, roughly
a quarter of a month's credits in his own voice.

Everything is in `listen-pdf/listen_pdf.py` (uv inline deps, Python 3.12). Steps each read the work
dir, so they can be re-run alone:

1. **Get the PDF** into a fresh scratch dir: `curl -sSfL -o /tmp/<name>/src/report.pdf <url>`.
2. **Split.**
   `uv run listen-pdf/listen_pdf.py split /tmp/<name>/work /tmp/<name>/src/report.pdf --stop-at Footnotes`
   (prints each part's title and size). A chapter is any short block whose font is at least
   `--chapter-size` pt (default 16). If the chapters come out wrong, find the heading sizes first
   with PyMuPDF (`page.get_text("dict")`, look at span sizes). Read a few parts in `parts.json`
   before rendering. Fix odd titles by editing `parts.json` directly. Parts under 1500 characters
   merge into the next. Court filings and other plain documents have headings in body type, so size
   can't find them. Options for those: `--min-size 11` drops spans smaller than the body (footnotes
   and their superscript markers), `--drop REGEX` drops page furniture like
   `^(Case 1:26-cv|Document 4-16|Page \d+ of)`, and `--heading-marker REGEX` makes the block before
   each match a chapter heading. In Wu's declaration every heading is followed by
   `^Responsive to Request`; pass `--chapter-size 99` so size never triggers. A heading that wraps
   onto two lines comes out with its first line as the last paragraph of the previous part, so move
   it into the title.
3. **Render.** `uv run listen-pdf/listen_pdf.py render /tmp/<name>/work` in the background
   (`run_in_background`). The first run spends about 30 seconds downloading the model and spaCy's
   `en_core_web_sm`. `phonemizer: words count mismatch` warnings are harmless. It's resumable:
   finished `parts/NN.wav` files are skipped, so delete one to re-render it. Output: `full.mp3` (48
   kbps mono, about 22 MB an hour) and `starts.json`.
4. **Upload** to R2, from the repo root:
   `npx wrangler r2 object put personal-website-listen/tmp-<name-with-dashes>/full.mp3 --file /tmp/<name>/work/full.mp3 --content-type audio/mpeg --remote`.
   The Worker serves `/listen/<key>` from that bucket with Range support (`worker/index.js`,
   `serveNarration`). This needs `wrangler login` on the Mac. If `npx wrangler whoami` says you're
   not logged in, ask Robbie to run `npx wrangler login` in this repo. Don't look for tokens in env
   files.
5. **Page.**
   `uv run listen-pdf/listen_pdf.py page /tmp/<name>/work <name> --title "…" --source "METR, Nov 5 2026." --pdf-url <url>`
   writes `tmp/<name>/index.html` from `listen-pdf/template.html`. Then run `./lint.sh`, commit and
   push to `main` (the deploy takes about 30 seconds).
6. **Check, then text.**
   `curl -sI -H "Range: bytes=0-99" https://rwmt.me/listen/tmp-<name-with-dashes>/full.mp3` should
   return 206 once the upload is in. Text Robbie the page link from his Mac with Messages (handle in
   `~/repos/dotfiles-private/claude-notes/personal-info.md`):
   `osascript -e 'on run argv' -e 'tell application "Messages" to send (item 1 of argv) to buddy (item 2 of argv) of (1st service whose service type = iMessage)' -e 'end run' "<text>" "<handle>"`.
   Passing the text as argv avoids AppleScript quoting.

   **No wrangler login?** Don't wait. Text him the mp3 itself: same osascript, but
   `send (POSIX file (item 1 of argv))` with the mp3's path. iMessage takes files of this size, and
   Messages on iOS plays the attachment in the background. Copy the mp3 to
   `~/Pictures/claude-listen/` first and send from there (that worked on Dec 16; sending straight
   from `/tmp` wasn't tried, and Messages is sandboxed). To confirm, the newest `is_from_me` row in
   `~/Library/Messages/chat.db` should have `is_delivered=1` and `error=0`. Upload and push the page
   later.

Gotchas:

- Tables, figure labels and checklists are read out raw and sound garbled. That's accepted. Cut them
  in `parts.json` only if Robbie asks.
- Use one merged mp3, not per-chapter files: iOS lock-screen play doesn't resume across `ended`
  auto-advance. The template sets explicit `mediaSession` handlers for the same reason.
- Each page saves its resume position under its own localStorage key (`listen:<name>:t`). The two
  pages made before this skill existed (`tmp/scaling_policy`, `tmp/ai_rd_update`) share a key.
- If Robbie's phone shows a stale page, text the link again with `?v=2`.
- mp3s never go in git (`.gitignore` has `/listen/**/*.mp3`). They live only in R2.

## Voices and hosting (Dec 16, 2026)

- **Voice.** Robbie judged the Kokoro narration poor. Default to `--engine qwen`: Qwen3-TTS on MLX,
  cloning one reference clip (`--ref-audio` wav + `--ref-text`, its exact transcript) for every
  paragraph so the voice doesn't drift. The reference used for METR was made once with Qwen's
  VoiceDesign model ("a calm, clear middle-aged British male narrator…"); keep a copy of it beside
  the work dir. It runs about 1.6x real time on this Mac, so a 97-minute report took about 2.5
  hours. Run it with the maximum background timeout and re-run after a kill: it resumes. ElevenLabs
  (`--engine elevenlabs`, voice `daniel` or `robbie`) is better still, but needs
  `ELEVENLABS_API_KEY`, which is only in `.env` on Robbie's other Mac. Voxtral was about 3x slower
  than real time.
- **Hosting without R2.** If wrangler isn't logged in, Robbie OK'd committing the mp3 next to the
  page: render with `--kbps 32` so it stays under Cloudflare's 25 MiB asset limit (about 100
  minutes), copy it to `tmp/<name>/full.mp3`, and pass `--audio-url /tmp/<name>/full.mp3` to `page`.
  Push with `git -c http.postBuffer=524288000 push`, because the default buffer drops the connection
  on a 20 MB object.
- **Never overwrite an existing page.** A redo goes at a new `tmp/<name>/` (e.g. `metr_ai_rd_qwen`
  next to `metr_ai_rd_web`).
