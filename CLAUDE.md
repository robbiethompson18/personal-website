# CLAUDE.md

@~/.claude/personal-repo-rules.md

## Linting

Run `./lint.sh` after editing HTML **or any Markdown** (posts, skills, `CLAUDE.md`, notes) —
Prettier reflows markdown prose + lists to 100 cols, so **don't hand-wrap markdown** (write long
lines; lint rewraps them).

In chat replies never write LaTeX (`$10^{20}$`): the terminal doesn't render it, so write `1e20`.
LaTeX stays correct inside posts, which render KaTeX.

Agents underuse `CODE_SMELL.md`; when you notice or leave debt, add a dated note there instead of
relying on memory.

## Blog

Robbie writes all the blog posts. Help him with coding, but never with writing or research, unless
he asks explicitly. If he does ask you to research and fill in numbers, do so, but **do not** assume
this gives you license to fix his typos or edit his prose. And do not _hedge_ so damn hard whenever
you fill in a number. Robbie will often be editing at the same time as you: try to edit a file max
five times before returning control to Robbie and asking him to stop editing.

**Comments you leave in a post get their own paragraph.** Never put an HTML comment
(`<!-- @robbie done … -->`) inline in Robbie's prose or bullets: fill the blank in place and put the
comment below that paragraph or list. The exception is `/blog-review`, whose `<!-- @claude … -->`
review comments go inline right after the text they're about (see that skill).

**When Robbie is editing live, his saves can overwrite yours.** After answering a note in a post,
check a few seconds later that the answer is still in the file and write it again if not. Keep
trying; don't move answers to a side file.

**Cross-posting** a published post to Substack (the default; not LessWrong unless asked, and never
email subscribers) lives in the `/crosspost` skill — the import, the cleanup of its artifacts, and
web-only publishing.

## Blog structure

Static site built by `build.js` (`npm run build`). Source lives in `posts/`, generated HTML lands in
`blog/` (committed — Cloudflare serves the repo root as committed, with no build step on deploy).
The landing page is `index.html` + `style.css`; blog pages use `blog.css` + `footnotes.js`.

**Local dev:** `npm run dev` watches `posts/` (rebuild on save) and serves `.dev/` on port 7000.
Caddy proxies it at http://rwmt.localhost/ (https works too; the old robbiewmthompson.localhost
still does). Ctrl-C stops both. `DEV=1` builds into `.dev/` (gitignored) rather than the committed
`blog/`, because DEV rewrites every post's back-link to `/blog/drafts/` and the watcher rebuilds all
posts on any `posts/` change — see CODE_SMELL. Run `git config core.hooksPath hooks` once per clone
to enable the pre-commit backstop.

**Don't wait for the deploy.** Pushing to `main` deploys (Cloudflare Workers Builds, ~30s). Once the
push succeeds, report and return: don't sleep, poll or curl the live site to check it went out. The
exception is a task that needs the live page, like `/crosspost`, whose importer fetches from the
live site.

**One convention, no exceptions:** every post is a folder `posts/<slug>/` containing a
`FINAL_POST.md`. The builder renders that file to `/blog/<slug>/`. Everything else in the folder is
for Robbie, not the reader:

- `POST_DRAFT.md`, `POST_RESEARCH.md` — working files, ignored by the build.
- `charts/`, images, any non-`.md` asset — copied next to the post; reference with relative paths
  like `![](charts/foo.png)`.

**Check the slug before a post goes live.** The folder name is the URL, and Robbie often drafts
under a working name. Before the first push with `draft: false`, tell Robbie the URL. If the slug
isn't the kebab-cased title (`ea-depressing` for "EA Is Saintly and Depressing"), ask whether to
rename the folder first. Renaming after it's live needs `redirect_from`.

**Frontmatter** at the top of `FINAL_POST.md`:

```
---
title:    Post Title        # required
date:     2026-06-30        # required; sorts the index, sets the RSS pubDate
draft:    true              # optional; renders at its URL but stays out of index + feed
project:  true              # optional; lists at /projects/ instead of /blog/ (URL stays /blog/<slug>/)
rating:   5                 # optional; 1-5, shown as stars next to the date on the index (default 3)
repo:     https://…         # optional; renders a GitHub link inline with the dates
source:   ../other/x.md     # optional; upstream file for `node sync-post.js <slug>` (see below)
redirect_from: old-slug, older  # optional; after renaming a post's folder, old /blog/<slug>/ URLs forward here
external: https://…         # optional; no page built, the index links here instead (body ignored, not in feed)
logo:     /assets/logos/x.png  # optional, with external; host wordmark shown faded beside the index row
---
```

**Standalone pages.** A page that isn't a post (the date-me doc at `/dateme/`) is a folder
`pages/<slug>/` with an `index.md`. The builder renders it to `/<slug>/` at the repo root with the
post pipeline and template (same `title` + `date` frontmatter, assets copied alongside) minus the
blog chrome: no back-link, footer or banner, and no index or feed lists it.

**Posts sourced from another repo.** A post whose text lives in another repo (e.g.
`natural-deduction-takehome` ← `../nd-takehome/writeup.md`) gets a `source:` frontmatter line, and
`node sync-post.js <slug>` copies that file's body in. If the upstream has frontmatter, it owns the
header: its keys (title, date, draft, rating, …) overwrite the blog's key by key, `written_on:`
fills `date:`, and a leading `# ` heading becomes `title:` (details in `sync-post.js`). It is
**not** part of the build — run it by hand when upstream changes. It overwrites the body, so any
blog-side edits are lost; `git diff` afterwards is the safety net. Prettier adds a blank line before
headings, so the synced copy differs from upstream by whitespace only — that's stable, not churn.

**Title Case.** Post titles and headings are Title Case, with short articles, prepositions and
conjunctions lowercase (a, an, the, and, or, but, of, for, on, in, to, at, as, by, with, from): "A
Bullshit Job for Every American", not "For". Every other word is capitalized, including short verbs
(Is, Are, Do) and "Than". The first word and the word after a colon are always capitalized. A post
with a `source:` line gets its title from upstream, so fix it there too.

**External links open in a new tab.** `build.js` adds `target="_blank"` to every markdown link whose
host isn't this site; same-site and in-page links stay in the tab. A raw `<a>` written in a post's
HTML doesn't get it, so add the attribute by hand there.

**Inkhaven ("IH"): one submission per day, never two.** Robbie submits one post a day to the
Inkhaven portal. Before submitting, check today has no submission; if it does, stop and ask. How to
submit is in `docs/inkhaven.md`.

**No subtitles.** The builder doesn't support them and Robbie doesn't like them — don't add a
subtitle anywhere (posts, Substack drafts).

The blog index and `feed.xml` auto-source every non-draft post, newest first. To publish a draft,
set `draft: false` and fix the date.

**Everything committed is public, and that's fine.** The repo is public and Cloudflare serves the
repo root (minus `.assetsignore`), so drafts, `/blog/drafts/`, `POST_DRAFT.md` / `POST_RESEARCH.md`,
and chart `.py` source are all reachable at rwmt.me (and on GitHub). This is intentional: "draft"
means unlisted (out of index + feed), not secret. Don't flag it or try to fix it.

**Why markdown?** It's the most portable form of the writing: editable in vim, easy to work on with
Claude, clean in git diffs, and the _same_ file feeds the website, the RSS feed, a LessWrong
cross-post, and an email newsletter later. Static images/diagrams go in with `![]()`; because
markdown-it runs with `html: true`, interactive JS/SVG charts can be embedded inline when a flat
image isn't enough — so markdown doesn't cap what a post can hold.

**Asides, verbatim prompts, includes** Collapsible `<details class="aside">` boxes, ` ```prompt `
fences for pasted eval prompts (never paste them bare: markdown and Prettier both mangle them), and
`<!-- include excerpts/foo.md -->` to keep long excerpts out of `FINAL_POST.md`, and ` ```claude `
fences for text Claude wrote (orange box, "generated by Claude" tooltip). The mechanics and gotchas
are in the note below; read it before using any of them.

**Note placement** Write a `[^id]:` footnote or `{@id}:` source definition anywhere and don't
hand-place it: `./lint.sh` (and saving a post in vim) runs `place-notes.js`, which moves each
footnote definition directly below the block that first references it and each source to the end of
the file. The rendered page is the same either way. Posts with a `source:` line are skipped.

**Sources** If you're just adding a source, use that syntax for the nice purple underline, instead
of creating a footnote. For example: `[40,000 Americans](@nhtsa)`

**Video** `![alt](clip.mp4)` renders as a `<video>` player instead of an image (`.mp4` only). A
sibling `clip.jpg` becomes the poster; add one, because iOS Safari shows an empty box without it. To
make one video smaller, put a height in the title slot: `![alt](clip.mp4 "400px")`. Re-encode before
adding a clip, since it lives in git forever, twice (`posts/` + `blog/`): about 720px wide and 2-3
MB, e.g.
`ffmpeg -i in.mov -vf scale=720:-2 -c:v libx264 -crf 28 -c:a aac -b:a 64k -movflags +faststart clip.mp4`
(check the size and raise `-crf` if it's over), then
`ffmpeg -ss 5 -i clip.mp4 -frames:v 1 clip.jpg`.

**Listen button** `npm run listen -- <slug>` reads a post aloud with ElevenLabs in two voices,
Robbie's own (an instant voice clone, `robbie`, on `eleven_v4`, 0.44 credits a character) and a
stock British narrator (`daniel`, on `eleven_v4_turbo`, 0.2 a character), into
`listen/<voice>/<slug>.mp3`, uploads each to the R2 bucket `personal-website-listen` at
`<voice>/<slug>.mp3` and records it in `listen/manifest.json` under the post and voice, with the
hash of what was read and `commit`, the commit of `FINAL_POST.md` it read (`+uncommitted` if the
file had unsaved changes). The build puts one Listen button per voice under the dates of every post
in that manifest. The mp3s are gitignored (together they are hundreds of MB): the Worker serves
`/listen/<voice>/<slug>.mp3` from R2, and the local copies are only what the dev server plays, so a
fresh clone has buttons that 404 locally. It is not part of the build and costs credits, so run it
by hand: `npm run listen` lists every published post with each voice's state (missing, stale because
the text, voice or model changed, or ok), its rating and its length; `-- --all` generates the
missing and stale ones, best-rated first; `--voice <name>` limits either to one voice;
`-- --text <slug>` prints what would be read. The key is `ELEVENLABS_API_KEY` in `.env` (gitignored;
Robbie's personal ElevenLabs account, Creator plan since Dec 10, 2026: 121,000 credits a month,
resetting on the 9th. Past those, pay-as-you-go is prepaid top-ups (Billing → Add credits, $1.82 per
10,000 credits on Creator, kept 12 months); Robbie buys them by hand and wants Auto Top Up left off.
With none left ElevenLabs refuses until the reset). Measured cost: `eleven_v4` bills 0.44 credits a
character, about $0.48 for 1,000 words. A third voice, `openai` (OpenAI `gpt-4o-mini-tts`, voice
`fable`, asked for a British accent), is a stopgap for posts the credits didn't reach: `--all` skips
it unless named with `--voice openai`, the build shows its button only on posts with no Daniel
narration, and it needs `OPENAI_API_KEY`
(`agent-secret run OPENAI_API_KEY -- npm run listen -- --voice openai <slug>`). OpenAI now and then
skips or repeats a sentence, so transcribe new ones back and compare. Voices and models are
constants at the top of `listen.js`. After generating, run `npm run build` and commit the manifest.

**Listen pages for other people's documents** (a lab report, a court filing, an agent-written digest
Robbie wants on his phone) are a different pipeline: OpenAI narration, a `noindex` page at
`/tmp/<name>/` listed at `/audio/` (built from `audio/pages.json`), the mp3 in R2 at
`tmp-<name>/full.mp3` and never in git, link texted to Robbie. All of it is in the `/listen-page`
skill.

**Narrate every post you publish.** When a post goes live (first push with `draft: false`), start
`npm run listen -- <slug>` in the background after the push, then `npm run build` and commit and
push the manifest. It must never hold up publishing: if it fails or credits run out, publish anyway
and tell Robbie. Re-narrating after edits is not routine yet; `npm run listen` shows which posts
went stale.

**Photos** Wrap photos in `<div class="photo-row">`: they sit centred on one line, all the same
height whatever their shapes, as big as fits the column. The height tops out at what two square
photos side by side would get; set a lower cap per row with `style="--h: 200px"`. Use bare `<img>`
lines, or `<figure><img …><figcaption>…</figcaption></figure>` to caption one photo. It's an HTML
block, so captions are plain text, not markdown. The build reads each photo's dimensions, so the
`src` must be a file in the post folder.

### Charts

Charts are Altair (Python) → static dark PNG + SVG at build time. **All the how-to — the pipeline,
the shared dark theme, agreed sizes (bars 200 / scatters 560), font-scaling rule, and title/subtitle
conventions — lives in the `/graph` skill (`.claude/skills/graph/SKILL.md`).** Read it before
authoring or editing a chart.

## Docs

- [Inkhaven submission — read before submitting a post to Inkhaven ("submit to IH")](docs/inkhaven.md)
  — portal URL, the one-per-day rule and how to check it, why the link must be pasted rather than
  typed, what success looks like
- [Cloudflare hosting — read before changing how the site is deployed or served, touching DNS, or debugging a push that didn't go live](docs/cloudflare-hosting.md)
  — the rwmt.me domain and why robbiewmthompson.com, its route and the feed GUIDs stay, how a
  request is served, deploy on push with no build step, the www redirect rule, the email-sending
  setup behind comment notifications, Range and custom-domain gotchas, why GitHub Pages was left on
- [Asides, verbatim prompts, includes, Claude-written text — read before adding a collapsible box, pasting an eval prompt/transcript, splitting an excerpt out of a post, or marking text Claude wrote](docs/asides-prompts-includes.md)
  — the blank-line rule, why bare pasted text breaks, the `prompt` fence, prettier-ignore ranges,
  the include directive, cache-busting
- [AI-generated images — read before generating or editing an image for a post, or making a before/after pair from a real photo](docs/ai-images.md)
  — which models Robbie picked and what he rejected, the Codex and OpenRouter commands, prompt
  techniques that worked, licensing and caption conventions
- [Small probe models vs the frontier roster on eval awareness — read before claiming Qwen3.8-27B / Gemma 4 31B / GPT-OSS-20B are or aren't representative](docs/eval-awareness-small-vs-frontier.md)
  — where each half's numbers live, the config-intersection and system-prompt gotchas, the
  apples-to-apples table, why the "different regime" caveat was dropped
