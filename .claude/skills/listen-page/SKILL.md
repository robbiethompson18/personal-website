---
name: listen-page
description:
  Turn a document (a PDF such as a lab risk report, a METR assessment, a court filing or a paper, or
  a markdown or text file such as notes an agent wrote) into a narrated "listen page" at
  rwmt.me/tmp/<name>/, listed at rwmt.me/audio/, then text Robbie the link. Use when Robbie asks for
  a "listen page", "listenable version", "read it aloud", "audio version", "podcast of this" or "put
  it on my website so I can listen" for anything that isn't one of his own posts. Also use to remove
  a listen page or tidy the audio bucket.
---

# Listen pages

A listen page is one mp3 of the whole document plus a tappable chapter list, ±30s, speed and
lock-screen controls, at `https://rwmt.me/tmp/<name>/`. Every page is listed at
`https://rwmt.me/audio/`. Both are `noindex` and linked from nowhere else. It's for other people's
documents and for agent-written digests. Robbie's own posts get the Listen button instead
(`npm run listen`, see `AGENTS.md`).

Three rules, each learned from a mess on Dec 16-17, 2026:

- **Look before you narrate.** Read `audio/pages.json` first. If the document is already there, text
  Robbie that link instead of making another. Two sessions narrated the same declaration on the same
  night.
- **Audio lives in R2 and nowhere else.** Never commit an mp3 (`.gitignore` blocks `tmp/**/*.mp3`),
  never leave one in another repo, and delete the work dir when the page is live.
- **One name, one key, one entry.** A page `tmp/<name>/` plays `tmp-<name>/full.mp3` in R2 (`_`
  becomes `-`) and has one entry in `audio/pages.json`. Don't invent other key layouts.

Everything is in `listen-page/listen_page.py` (uv inline deps, Python 3.12). Each step reads the
work dir, so any step can be re-run alone. Use a fresh scratch dir as the work dir, never a folder
in a repo.

1. **Split the document into chapters.**
   - A PDF: `uv run listen-page/listen_page.py split <work> <file.pdf> --stop-at Footnotes`. A
     chapter is any short block whose font is at least `--chapter-size` pt (default 16). If chapters
     come out wrong, look at the heading sizes with PyMuPDF (`page.get_text("dict")`, span sizes).
     Court filings and other plain documents have headings in body type, so size can't find them:
     `--min-size 11` drops spans smaller than the body (footnotes and their markers), `--drop REGEX`
     drops page furniture such as `^(Case 1:26-cv|Document 4-16|Page \d+ of)`, and
     `--heading-marker REGEX` makes the block before each match a heading (in Wu's declaration every
     heading is followed by `^Responsive to Request`; pass `--chapter-size 99` so size never
     triggers).
   - Markdown or plain text: `uv run listen-page/listen_page.py text <work> <file.md> --level 2`.
     Headings down to `--level` start a chapter, deeper ones are read as a line, blockquotes become
     "Quote. … End quote.", tables and HTML comments are dropped.

   Either way, read a few parts in `<work>/parts.json` before rendering and fix odd titles there.
   Parts under 1500 characters merge into the previous one. Remove anything that should not be on a
   public URL (Slack-derived text, file paths, notes addressed to Robbie): the page is unlisted, not
   private.

2. **Render.** `uv run listen-page/listen_page.py render <work>`. The default engine is OpenAI
   (`gpt-4o-mini-tts`, voice `cedar`), which Robbie picked on Dec 17, 2026 after judging Kokoro poor
   and macOS `say` robotic. An hour of audio takes about a minute and costs roughly a dollar (an
   estimate; nobody has checked the bill). It needs `OPENAI_API_KEY`, see below. It's resumable:
   finished `parts/NN.wav` are skipped, so delete one to redo it. Output: `full.mp3` (64 kbps mono,
   about 29 MB an hour) and `starts.json`.

3. **Check.** `uv run listen-page/listen_page.py check <work>` transcribes every request's audio
   back and prints how well it matches the text. Names and numbers cost a few points, so 0.93 to
   0.99 is normal. Anything under 0.9 is flagged: read its `.heard.txt` beside its `.txt` in
   `parts/`, and if a sentence was skipped or repeated, delete that part's wav and render again.

4. **Upload.** `uv run listen-page/listen_page.py upload <work> <name>` puts `full.mp3` in the R2
   bucket `personal-website-listen` and confirms the site serves it. It refuses a key that already
   exists, because the Worker serves `/listen/` as immutable for a year: a second upload to the same
   key never reaches a phone that played the first. A redo goes under a new name (`<name>_v2`). It
   needs `wrangler login` on the Mac. If `npx wrangler whoami` says you're not logged in, ask Robbie
   to run `npx wrangler login` in this repo; don't look for tokens in env files.

5. **Page.**
   `uv run listen-page/listen_page.py page <work> <name> --title "…" --source "METR, Nov 5 2026." --source-url <url>`
   (`--link-label Original` when the link isn't a PDF). It writes `tmp/<name>/index.html`, appends
   the entry to `audio/pages.json` and rebuilds `audio/index.html`. Then `./lint.sh`, commit those
   three paths only, and push to `main` (the deploy takes about 30 seconds). `./lint.sh` may reflow
   a post Robbie is editing; don't commit that.

6. **Text Robbie the page link**, from his Mac with Messages (handle in
   `~/repos/dotfiles-private/claude-notes/personal-info.md`):
   `osascript -e 'on run argv' -e 'tell application "Messages" to send (item 1 of argv) to participant (item 2 of argv) of (1st account whose service type = iMessage)' -e 'end run' "<text>" "<handle>"`.
   Start the text with `Written by Robbie's Claude:` and give the length and the voice. Passing the
   text as argv avoids AppleScript quoting.

7. **Clean up.** Delete the work dir. Nothing outside R2, `tmp/<name>/` and `audio/` should be left.

## The OpenAI key

`render` and `check` read `OPENAI_API_KEY` from the environment. Which key depends on which Claude
account the session runs on (global `CLAUDE.md`, "API keys"):

- Robbie's personal account:
  `agent-secret run OPENAI_API_KEY -- uv run listen-page/listen_page.py render <work>`.
- His Redwood account (config dir `~/.claude-rwrs`): his Redwood key, never the personal one. The
  API keys note in the global `CLAUDE.md`'s Docs list says which name that is. Pass it to the script
  as `OPENAI_API_KEY`:
  `agent-secret run <NAME> -- sh -c 'OPENAI_API_KEY=$<NAME> uv run listen-page/listen_page.py render <work>'`.

When a key is made in the OpenAI console, the Copy button does not reach the clipboard from the
Chrome extension. Clicking into the key field and pressing cmd+A, cmd+C does, and copies the whole
dialog: pull the key out with `pbpaste | grep -o 'sk-[A-Za-z0-9_-]\{80,\}'` straight into
`agent-secret set <NAME>`. Check the clipboard is yours to overwrite first, and clear it only after
it held the key. On Dec 17 a session wiped something of Robbie's by clearing it unconditionally.

## Removing a page

Only when Robbie says which. Delete `tmp/<name>/`, delete its entry in `audio/pages.json`, run
`uv run listen-page/listen_page.py index`, commit and push, then
`npx wrangler r2 object delete personal-website-listen/tmp-<name-with-dashes>/full.mp3 --remote`.
The R2 delete is permanent, so say what is going before running it.

To see what is in the bucket (wrangler cannot list objects), page through
`https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/r2/buckets/personal-website-listen/objects`
with `agent-secret run CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID -- …`. Everything there should be
`daniel/<slug>.mp3` or `robbie/<slug>.mp3` (post narrations, listed in `listen/manifest.json`) or
`tmp-<name>/full.mp3` (listed in `audio/pages.json`).

## Gotchas

- Tables, figure labels and checklists in a PDF are read out raw and sound garbled. That's accepted.
  Cut them in `parts.json` only if Robbie asks.
- Use one merged mp3, not per-chapter files: iOS lock-screen play doesn't resume across `ended`
  auto-advance. The template sets explicit `mediaSession` handlers for the same reason.
- Each page saves its resume position under its own localStorage key (`listen:<name>:t`). The two
  oldest pages (`tmp/scaling_policy`, `tmp/ai_rd_update`) share a key.
- If Robbie's phone shows a stale page, text the link again with `?v=2`.
- `page` refuses to overwrite an existing `tmp/<name>/`.
- No wrangler login and Robbie wants it now: text him the mp3 itself (same osascript with
  `send (POSIX file (item 1 of argv))`; copy the mp3 to `~/Pictures/claude-listen/` first, since
  Messages is sandboxed), then upload and push the page later. Don't commit the mp3.

## Other engines

`--engine elevenlabs` (voice `daniel` or `robbie`, his own cloned voice) sounds best and costs the
most: a 50-page report is about 80k characters, roughly a quarter of a month's credits in his voice.
Use it only when he asks. It needs `ELEVENLABS_API_KEY` (his personal account, in `.env`).

`--engine kokoro` and `--engine qwen` run locally on MLX and are free. Robbie judged Kokoro poor.
Qwen3-TTS clones one reference clip (`--ref-audio` wav plus `--ref-text`, its exact transcript) for
every paragraph so the voice doesn't drift, and runs about 1.6x slower than real time: a 97-minute
report took 2.5 hours. `check` only works on OpenAI renders.
