---
name: watch-writing
description:
  Watch one blog post while Robbie writes it, waking once a minute to address every open `@c` note,
  fill in placeholders and fix typos. Use it when Robbie runs `/watch-writing <post>` or asks you to
  watch a post for `@c` notes.
---

# Watch Writing

Robbie writes a post with the file open and leaves notes for you inline, marked `@c` (e.g.
`@c link peltzman`, `@c plz add three sentences in a claude fence`). You poll the file once a minute
and handle each note as it appears, so he never has to ask. You also fill in placeholders he leaves
and fix his typos: running this skill is his explicit permission for those two, overriding the repo
`CLAUDE.md` rule against touching his typos.

## Setup (`/watch-writing <post>`)

1. **Resolve the post** to `posts/<folder>/FINAL_POST.md` (the folder name can have spaces; quote
   it). No argument, or several matches: list candidates and ask.
2. **No duplicate watchers.** `CronList`; if a job already watches this file, say so and stop.
3. **Schedule the tick** with `CronCreate`: cron `* * * * *`, recurring, prompt
   `/watch-writing <path> --tick`. Tell Robbie the job id, that it only fires while the session is
   idle, and that it lives only as long as this session (30 days max).
4. **Run one tick now**, so the file gets handled straight away.

## Tick (`/watch-writing <path> --tick`)

1. **Skip unchanged files.** Compare `shasum "<path>"` with the hash in
   `$TMPDIR/watch-writing/<folder>.sha`. Same hash → reply `no changes` and stop: no read, no edits,
   no lint. Most ticks end here.
2. **Read the whole file**, then do the three jobs below. The paragraph or bullet he is mid-way
   through (usually the last one, ending in an unfinished sentence) is off-limits for typos and
   placeholders, since he's still typing it. `@c` notes there are still fair game.
3. **`@c` notes.** Find them with `grep -nE '@c([^a-zA-Z0-9_]|$)'`, dropping lines containing
   `was "@c` (done markers). `@claude` / `@claudereviewer` are not `@c` notes, and `/blog-review`'s
   `<!-- @claude … -->` comments are for Robbie, so never act on them. Do exactly what each note
   asks and nothing more. When he asks for a number, give it without hedging. Text you write that
   goes into the post (rather than a link or a cite) goes in a ` ```claude ` fence unless the note
   says otherwise.
4. **Placeholders.** These are blanks he left to be filled: `XX`, `TK`, `???`, `N%`, `[link]`,
   `[cite]`, `[number]`, `(source?)` and similar. Fill each in place. A number or a fact goes
   inline; a link uses the post's `[text](url)` or `[text](@id)` source syntax. Research it properly
   and don't hedge the number. If you can't tell what a placeholder wants, leave it and ask in your
   reply.
5. **Typos.** Fix only real misspellings, doubled words, wrong homophones, clear agreement slips
   ("the kids feels") and broken markdown or links, the same bar as `/blog-review`. Never change
   style, word choice, US/UK spelling, his deliberate casual spellings, or anything you're not sure
   is a mistake.
6. **Mark notes and placeholders done** with
   `<!-- @robbie done (was "<note or placeholder text>"): <one line on what you did> -->`, replacing
   the note's text. Per `CLAUDE.md`, the marker gets its own paragraph below the paragraph or list
   it belongs to, never inline in his prose; inside a footnote, keep it indented as part of the
   footnote. Typo fixes get no marker.
7. **Lint only this file:** `npx prettier --write "<path>"`. Don't run `./lint.sh`: it rewrites
   every markdown file in the repo, including any he has open.
8. **Save the new hash** to the `.sha` file, after your edits and lint, so your own changes don't
   trigger the next tick.
9. **Report** one line per note or placeholder, plus the typo fixes as `old → new`. Nothing to do →
   `nothing to fix`.

**His saves can clobber yours.** If his editor saves an old buffer over your edit, the file's hash
changes and the next tick sees the note, placeholder or typo again and redoes it. That is the
recovery, so don't fight it within a tick. If the same fix gets undone three ticks running, tell him
his editor isn't reloading the file. If he reverts a typo fix while keeping your other edits, he
meant that spelling: leave it alone from then on.

## Stopping

`CronDelete` the job when Robbie says stop, or when the post's frontmatter flips to `draft: false`.
Say that you stopped.
