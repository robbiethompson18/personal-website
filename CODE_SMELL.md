Agents: write down any times you ran into code smell, or left some code smell to preserve backwards
compatibility, or just couldn't think of a clean way to do something, or left code smell because you
wanted to keep your changes targeted.

Use Pacific time for timestamps.

May 28 12:06pm PDT: EXAMPLE ENTRY. Left an example in CODE_SMELL.md so that other agents know what
format to follow.

Jun 29, 2026: build.js has a hand-rolled frontmatter parser (split each line on first colon) instead
of pulling in a YAML dep like gray-matter. Fine for title/subtitle/date, but it can't do multi-line
values, quoted strings, or escaping. Upgrade to gray-matter if frontmatter ever needs to get fancy.

Jul 1, 2026: blog/ + feed.xml are committed build output (GitHub Pages serves the repo root), so one
prose edit dirties the source md, the post HTML, both indexes, and feed.xml — and every regenerated
chart PNG lands as a new git blob twice (posts/ + blog/), growing history monotonically. Considered
moving the build to CI (Actions → gh-pages branch); decided against for now: it adds a deploy moving
part and breaks "what's committed is what's live". Revisit if repo size or multi-agent
ship-only-my-code conflicts get painful.

Jul 27, 2026: lint.sh claims to format HTML but its `*.html` glob only reaches root-level files, so
nested standalone pages such as tutoring/index.html are skipped. Expand the Prettier inputs if more
nested HTML pages are added.

Aug 11, 2026: build.js's footnote-definition checker (`/^\[\^([^\]]+)\]:/gm`) requires the `[^id]:`
line to start at column 0, so a footnote defined under an indented list item (e.g.
`posts/bobs-diet/FINAL_POST.md`'s `[^CFF]`, nested two spaces under a bullet) gets flagged as
"referenced but never defined" even though markdown-it-footnote renders it correctly. False
positive, not a real bug — the regex just doesn't account for list-item indentation. Fix by
stripping leading whitespace before matching, or documenting that footnote defs should stay
flush-left. Nov 17, 2026: `place-notes.js` (run by lint.sh) now moves every referenced definition to
column 0 below its block, so this only bites between writing a nested definition and the next lint.
The regex is unchanged.

Sep 3, 2026: the `/graph` skill fixes agreed heights for bar charts (200) and scatterplots (560) but
says nothing about line charts, which have neither's shape — a 15-point series at 560 is mostly
whitespace, at 200 it's a squashed ribbon. `posts/natural-deduction-takehome/charts/` picked 300 for
both of its line charts, unblessed. Add a line-chart height to the skill so the next agent doesn't
re-invent one.

Sep 3, 2026: `npm run dev` sets DEV=true, which makes build.js emit `/blog/drafts/` instead of
`/blog/` for every post's back-link (build.js `blogHref`). Since blog/ is committed build output,
any commit taken while the dev server has rebuilt will silently repoint all ~36 published posts' "←
Blog" links at the drafts index on the live site. Caught once during a ship (36 dirty index.html,
each a one-line back-link change) and fixed by running `npm run build` before committing. Either
make ship always prod-build first, have lint.sh fail when a committed blog/*.html contains
`/blog/drafts/` in a post back-link, or stop letting DEV touch committed output.

Sep 3, 2026 (same day, fixed): it recurred twice more in one session — including on a `sync-post.js`
write, which counts as a `posts/` change and so retriggers the watcher after a prod build. Took the
third option: `DEV=1` now builds into `.dev/` (gitignored), which the build fills out with symlinks
to the root's static files so `http.server --directory .dev` still serves a whole site. A DEV build
now touches zero tracked files. `hooks/pre-commit` is the backstop, refusing any staged
`blog/**/index.html` that contains `/blog/drafts/` (the drafts index itself is exempt); enable it
per clone with `git config core.hooksPath hooks`.

Nov 13, 2026: `![alt](clip.mp4)` → `<video>` (build.js image renderer) left three rough edges. (1)
The tag has no `width`/`height`, because the build doesn't probe the file, so the page below a video
shifts when the poster or metadata loads. (2) `export.js` (LessWrong) only absolutizes `charts/…`
image paths, so a video, like any other non-chart image such as
`posts/bobs-feet-much-more-than-you-wanted-to-know/your-speed-sign.jpg`, exports as a relative path
that LessWrong can't load; the image half of that predates the video rule. (3) A video inside a
` ```claude ` fence gets no poster, because that fence renders with a fresh env and the poster
lookup needs the post's folder.

Nov 15, 2026: standalone pages (`pages/<slug>/index.md` → `/<slug>/`, added for `/dateme/`) make
build.js write generated output outside `blog/`: a tracked `dateme/` at the repo root. Four rough
edges. (1) `npm run build && git add blog feed.xml` (the habit, and what `hooks/pre-commit` prints)
misses it. (2) Nothing checks the slug, so `pages/assets/` would write an `index.html` into the real
`assets/`. (3) Deleting a page's source leaves its generated folder behind; that was already true of
posts. (4) A standalone page reuses the post template, so it gets the shared layout's
`og:type: article` and RSS `<link>`; split the template if a page ever needs to look less like a
post.

Nov 15, 2026: first-party analytics (`hit.js`, `worker/api.js`, D1) left six rough edges. (1)
Nothing rate-limits `/api/hit` and `/api/like`: the Origin and User-Agent checks stop browsers on
other sites and lazy bots, but anyone with curl can forge both, inflate counts, and burn the free
plan's 100k D1 row writes a day (a hit is about 2). Add a Cloudflare rate-limiting rule if it ever
happens. (2) `visitors` and `likes` keep one row per visitor per page per day forever. The hashes
are meaningless once their salt is deleted, but the rows pile up; roll old days up into counts if
the tables get big. (3) `calendar/index.html` loads `hit.js` as a blocking script, so the redirect
waits on one small fetch. A deferred one never ran before the redirect (0 of 5 views counted in
headless Chrome). (4) `index.html` and `calendar/index.html` are hand-written, so they load an
unversioned `/hit.js` and lean on the host's revalidation rather than `versioned()`. (5) The
hostname `rwmt.me` is hard-coded in `hit.js` as well as `site.js` (hit.js is a plain browser script,
so it can't import site.js; the 2026-12-05 domain move had to change both). (6)
`worker/worker.test.js` shells out to a globally installed `wrangler` and depends on real content
(`/dateme/`, `/blog/a-touch-feral/` and its video); renaming those breaks the tests, not the site.

Nov 15, 2026: the move to Cloudflare (`docs/cloudflare-hosting.md`) left four loose ends. (1) GitHub
Pages is still enabled and builds every push; it was left on so resolvers with the old nameservers
cached still reach a working site. Turn it off after Nov 18, 2026 and delete the root `CNAME` file.
(2) The www redirect rule, the "Always Use HTTPS" setting and the DNS records live only in the
Cloudflare dashboard, not in the repo. (3) Deploys upload committed build output and run no build,
so a push without `npm run build` publishes stale HTML; `hooks/pre-commit` is the only backstop. (4)
There is no `404.html`, so an unknown path returns an empty 404.

Nov 16, 2026: comments (`comments.js`, `worker/api.js`, `migrations/0002_comments.sql`) left eight
rough edges. (1) No rate limit and no Turnstile, by Robbie's choice. The Origin and User-Agent
checks stop browsers on other sites and lazy bots, but anyone with curl can forge both and flood a
post, and every comment is also one email to Robbie. If it happens, add a Cloudflare rate-limiting
rule on `/api/comment` first, Turnstile second. (2) The caps (name 40, comment 5,000) are written
twice: `MAX_NAME` / `MAX_COMMENT` in `api.js` and the form's `maxlength`s in `build.js`. (3)
`RESERVED_NAME` only catches plain and fullwidth spellings of Robbie's name; lookalike letters
(Cyrillic "о") get through. The author badge is the real signal. (4) `POST_PATH` is
`/blog/<one segment>/`, so `/blog/drafts/` and `/blog/archive/` (index pages, which are 200 HTML)
accept comments that no page ever shows. (5) `GET /api/comments` returns every comment on a post, no
paging. (6) `worker.test.js` checks the notification by reading wrangler dev's log for the
"Subject:" line its local `send_email` simulator prints, so a wrangler upgrade that rewords that log
breaks the test, not the feature. The same simulator (wrangler 4.62) ignores a binding's
`destination_address`, which is why the recipient is `vars.NOTIFY_EMAIL` passed as `to`, not fixed
on the binding. (7) `worker.test.js`'s `db()` is `execFileSync`, which blocks the event loop for a
second or more; a `beforeEach` that yields one turn papers over the ECONNRESET that caused (dead
keep-alive socket). Making `db()` async is the real fix. (8) The Email Sending domain, the verified
destination address and the `AUTHOR_KEY` secret live only in the Cloudflare account, not in the repo
(`docs/cloudflare-hosting.md` describes them).

Nov 17, 2026: build.js's `stampPhotoRatios` finds photo-row children by regex over the rendered
HTML, so it only knows two shapes: a bare `<img …>` and `<figure><img …>` with nothing between the
tags and no attributes on the figure. A figure with a class, an img wrapped in a link, or a nested
`<div>` inside the row gets no `--ar` and silently lays out wrong. Switch to a real HTML parser (or
a markdown-it container) if photo rows grow more markup.

Nov 29, 2026: comments v2 client. (1) The input caps and the username pattern live twice, in
`comments.js` (`MAX_NAME`, `MAX_BODY`, `USERNAME`, the 30/200/254 maxlengths) and in
`worker/api.js`; nothing checks they agree. The email maxlength 254 is a guess, not a cap api.js
enforces. (2) `comments.js` redraws the whole thread on every change (post, edit, delete, sort,
fold, login) instead of patching the DOM. Drafts survive through the `drafts` map, but focus and
scroll position inside an open form don't. Fine at blog-comment volumes; revisit if a post ever gets
hundreds of comments. (3) Past `INDENT_CAP` (6) replies stop indenting and get no thread line, so a
depth-8 reply looks like a sibling of its depth-7 parent.

Nov 29, 2026: comments v2 server (`worker/api.js`). (1) The `AUTH_LIMIT` rate limit is per
Cloudflare location and approximate, and there's no per-account lockout, so a distributed password
guesser is only slowed down. (2) Every `GET /api/comments` re-renders every account comment's
markdown. Fine at blog volumes; cache `html` in a column if a post gets busy. (3) `comments.author`
now duplicates `users.admin` for new rows. It's kept because legacy author-key comments (no
`user_id`) need it, and those stay uneditable, even by Robbie, because they belong to no account.
(4) `mailLink` is exported only so `worker.test.js` can unit-test its cleanup on a failed send,
because wrangler dev's local send_email never fails. (5) A pending signup email doesn't stop a login
link to that address from making a second, separate account (the address has no verified owner yet),
so someone who signs up with an email and then uses "email me a login link" before confirming ends
up with two accounts. (Signup-email verification and ending other sessions on a password change,
noted here earlier today, are fixed.)

Dec 8, 2026: `workcal/index.html` is a copy of `calendar/index.html` with a different booking URL
(same blocking `hit.js`, same unversioned script). Two hand-written redirect stubs is fine; if a
third short link shows up, generate them in `build.js` from one list of slug → URL.

Dec 8, 2026: TODO, the Listen button narrations are in a stock ElevenLabs voice ("Daniel"), and
Robbie wants them in his own voice. Steps: he records a few minutes of clean speech and makes an
instant voice clone on his personal ElevenLabs account (the Starter plan includes it), then the
clone's voice id replaces `VOICE` at the top of `listen.js`. The voice id is part of each post's
hash, so every narrated post turns stale and `npm run listen -- --all` redoes all of them, followed
by `npm run build`, commit and push. Cost on `eleven_v4_turbo`: about 28,000 credits for the 29
posts narrated so far and about 28,000 more for the 27 without audio, against 40,000 credits a
month, so it takes two billing months or one top-up. Until then every new narration in the stock
voice is credits spent on audio that gets thrown away.
