# worker/

The site's Cloudflare Worker (`personal-website`, config in `/wrangler.jsonc`). Static files are
served straight from the asset store without running it; only paths in `assets.run_worker_first`
reach `index.js`. Everything in this folder is kept out of the public upload by `/.assetsignore`.

- `/*.mp4` and `/*.mp3` → `serveWithRanges` in `index.js`: answers Range requests with 206, which
  the asset store doesn't do and iOS Safari needs to play a video.
- `/listen/*.mp3` → `serveNarration` in `index.js`: a post's narration (`/listen.js`, repo root),
  read from the R2 bucket `personal-website-listen` (binding `LISTEN`). R2 cuts byte ranges itself.
- `/api/*` → `api.js`: first-party analytics, post comments and commenter accounts, written to the
  D1 database `personal-website` (binding `DB`).
- `/api/digest` and the cron triggers → `digest.js`: Robbie's daily digest email (below).

## Daily digest

At 5pm Pacific the Worker emails Robbie (`NOTIFY_EMAIL`, from `digest@rwmt.me`) where his posts got
traffic and discussion, so he can go reply. It sends every day, quiet or not. It covers:

- The previous UTC day's views, visitors and likes, and the top posts, each with its reads that day
  (count, median engaged time, share that reached the end of the text). Kagi's line gets the same
  for the reads it referred, which says whether the Small Web bursts actually read the post.
- Every outside referrer per post that day, marked NEW if it never sent that post anyone before.
  Kagi is a single line, because its Small Web feed sends a burst for every new post.
- Hacker News: submissions of either domain from the last 14 days with points and comments, each
  one's comments from the last 24 hours (Robbie's own, `robthompson2018`, marked "you"), and
  comments elsewhere that link the site. From the public Algolia HN API.
- Comments on the site that day.
- Search links for X, Bluesky and Reddit. The referrer says only that a share exists (`t.co`), not
  whose, and Reddit's search API answers 403 to unauthenticated requests, from Cloudflare and from a
  home IP alike.

Crons are UTC only, so `wrangler.jsonc` fires at 00:00 and 01:00 UTC and `isSendHour` sends only on
the one that is 17:00 in `America/Los_Angeles`.

**Send one now:** `POST /api/digest` with `Authorization: Bearer $DIGEST_KEY` sends the email and
also answers with its text. The key is a Worker secret (`wrangler secret put DIGEST_KEY`), and its
value is in `/.envrc.local` (gitignored):
`source .envrc.local && curl -X POST -H "Authorization: Bearer $DIGEST_KEY" https://rwmt.me/api/digest`.
Wrong or missing key is 401, any other method 405.

## Analytics

`/hit.js` (repo root, loaded by every page) is the only caller. It sends only when
`location.hostname` is `rwmt.me`, so local dev never counts. No cookies, and counts are private to
Robbie: never display them on the site. The one exception is a post's likes once there are more than
5 (`GET /api/likes`, below).

- `POST /api/hit` with `{"path": "/dateme/", "referrer": "t.co"}` counts a page view. `referrer` is
  the hostname of `document.referrer`, `""` for none.
- `POST /api/like` with `{"path": "/blog/<slug>/"}` records a like. A post has two like buttons, a
  bare heart beside the title and a labelled one centred at the end of the text above Notes and
  Sources (`likeButton` and `withLikeRow` in `build.js`, `.like` in `blog.css`). Clicking either
  fills both. Like only, no unlike; the browser remembers it in localStorage under `liked:<path>`.
- `GET /api/likes?path=/blog/<slug>/` answers `{"count": n}` once the post has more than 5 likes
  (`SHOW_LIKES_OVER`), `{"count": null}` until then, so small counts never leave the database.
  hit.js leaves the count beside each heart blank until this answers, then shows the real count, or
  a gag one (`fakeCount`) for `null`, a failed request, or off the live site. 400 for a path that
  isn't a post, 405 for a method other than GET.
- `POST /api/read` with `{"id": "<32 hex>", "path", "referrer", "seconds", "depth"}` reports how one
  page load was read. `id` is random per load, made by hit.js and held only in the page's memory.
  `seconds` is engaged time: hit.js counts a second only while the tab is visible and there was a
  scroll, key, click, touch or mouse move in the last 2 minutes (`IDLE_MS`). `depth` (0-100) is the
  most of the text that has been on screen; the text ends at the like row on a post, the bottom of
  the page elsewhere, so a post that fits the screen is 100 on arrival. hit.js reports each time the
  tab is hidden (switching away, following a link, closing), so one load reports several times; the
  row keeps the largest `seconds` and `depth` and the first report's day, path and referrer.
  `seconds` over 3 hours is stored as 3 hours. Not every view gets a read: a crash or a browser that
  never fires `visibilitychange`/`pagehide` sends none.

The three POSTs answer 204. Rejections: 403 for a request that isn't same-origin (`Origin`,
`Sec-Fetch-Site`) or has a bot User-Agent, 413 for a body over 512 bytes, 400 for bad JSON, a
referrer that isn't a hostname, or a `path` the asset store doesn't serve as a 200 HTML page, 405
for a method other than POST, 404 for any other `/api/` path. `/api/read` is also 400 for an `id`
that isn't 32 lowercase hex, or a `seconds` or `depth` that isn't a whole number in range. A page
path must look like `/`, `/a/`, `/a/b/` (letters, digits, `-`, `_`), so a slug with a dot in it
would go uncounted.

## Comments

Every post (not standalone pages) ends with a comments section below Notes and Sources. `build.js`
renders it empty and hidden (`COMMENTS`), and `/comments.js` (repo root, loaded on posts only) fills
it and unhides it. Comments nest (replies to replies, any depth), can be voted on, and are public
the moment they are posted. No moderation queue, no count shown. Anyone can comment with or without
an account.

**Accounts.** A username (2-30 of letters, digits, `_`, `-`, unique in any case) plus a password and
an optional email, or an email alone via a login link. A session is a random token in an `sid`
cookie (`HttpOnly; Secure; SameSite=Lax; Path=/api/`, one year); the database stores only its
SHA-256, and the same goes for login-link tokens. Passwords are PBKDF2-SHA256, 100,000 iterations
(the WebCrypto cap on Workers), stored as `pbkdf2$<iterations>$<salt>$<hash>`. A login link is
`<post URL>#login=<token>`, valid once for 30 minutes. The token rides in the fragment, which
browsers never send to a server, so it stays out of logs and a mail scanner prefetching the link
can't spend it: `comments.js` reads it and POSTs it to `redeem`. Password reset is a login link
followed by `/api/auth/password`, which also ends every other session of the account. An email typed
at signup is only pending: it is sent a confirm link (a `login_links` row carrying the new user's
id), and only redeeming that sets `users.email`, so `users.email` is always an address its owner
proved they can read. A pending address can't log in or receive login links for the account.
`admin = 1` users (Robbie, seeded by the migration) can delete any comment; `banned = 1` users can
log in but not comment, edit or vote. Both are set by hand with `wrangler d1 execute`.

**Robbie.** His account (`Robbie`, admin, email `NOTIFY_EMAIL`) is created by `0003_accounts.sql`,
so nobody can register his name first. He logs in with a login link and can set a password after. A
name that reads as his (`RESERVED_NAME` in `api.js`: "Robbie", "Robbie Thompson", "Robbie W. M.
Thompson", any case or punctuation) can't be registered or typed as an anonymous name. A comment by
an admin, or a legacy one posted with the old author key (`author = 1`), gets the "author" badge;
the badge, not the name, is what can't be faked.

**Verified and anonymous.** An account's comment is verified: its name is the username, joined from
`users`. An anonymous comment's name is whatever was typed, trimmed to one line, capped at 40
characters, empty becoming `Anonymous`, and refused (403) if it is Robbie's or, in any case, any
account's username. "anonymous" can't be registered, so the default never collides. Legacy
author-key comments count as verified.

**Safety model.** Anonymous comments, and legacy ones, are plain text: stored as typed and put on
the page with `textContent`, so they can't carry markup or a link, which makes them worthless to
link spammers. Account comments are markdown, stored as typed and rendered server-side by
markdown-it (`md` in `api.js`) with `html: false`, so raw HTML in the source comes out escaped.
markdown-it's default `validateLink` drops `javascript:`, `vbscript:`, `file:` and most `data:`
links; images (tracking pixels) and tables are off; every link gets
`rel="nofollow ugc noopener" target="_blank"`. That rendered `html` is the only `innerHTML` on the
page. Keep it that way: never render anonymous text as markdown, never turn `html` on, never put
user text into `innerHTML` any other way.

### Endpoints

Every POST goes through the same checks as analytics (same-origin, bot User-Agent, body cap), and
the same-origin check is also the CSRF defence. A request without a valid session where one is
needed gets 401.

- `GET /api/comments?path=/blog/<slug>/` answers `{me, comments}`. `me` is `{id, username, admin}`
  or `null`. `comments` is flat, oldest first (`comments.js` builds the tree and sorts it), each
  `{id, parent, name, body, html, created, edited, author, verified, score, deleted, mine, vote}`.
  `html` is the rendered markdown for an account's comment, `null` for plain text; `body` is always
  the source. `mine` and `vote` (-1, 0, 1) are the viewer's. A deleted comment is still listed, with
  `name`, `body` and `html` empty, so its replies keep their place; `comments.js` hides it if
  nothing live hangs off it. Sent `no-store`, since it is per viewer.
- `POST /api/comment` with `{path, body, as, parent?, name?}` answers 201 with the comment in that
  shape. `as` is who the form said you'd post as, the username or `null` for anonymous; if the
  session doesn't match it (logged out or in from another tab since the page loaded, an expired
  cookie) the answer is 409 `{identity: true}` and nothing is stored, and a request without `as`
  is 400. Logged in, `name` is ignored. `parent` must be the id of a live comment on the same post.
  The body is capped at 5,000 characters, keeps its line breaks but not runs of blank lines, and the
  request at 32 KB.
- `POST /api/comment/edit` with `{id, body}`: your own live comment, 200 with the comment, `edited`
  set. 403 for someone else's or a deleted one.
- `POST /api/comment/delete` with `{id}`: your own, or any as an admin (so only an admin can delete
  an anonymous one). 204. Soft: `deleted = 1` and `name`, `body` emptied; the row and its votes
  stay.
- `POST /api/vote` with `{id, value}`, value -1, 1, or 0 to take it back: logged in, not on your own
  comment, 200 `{score}`. `comments.score` is a cache of `SUM(votes.value)`, recomputed in the same
  transaction as each vote.
- `POST /api/auth/signup` with `{username, password, email?, path?}`: 201 `{me}` and the cookie, or
  409 `{taken: "username" | "email"}` (`email` only when a verified account has it). With an email,
  `path` (the post the confirm link opens) is required, the address is emailed a confirm link and
  the answer adds `emailPending: true`. Passwords are 8-200 characters.
- `POST /api/auth/login` with `{username, password}` (`username` may be the email): 200 `{me}` and
  the cookie, or 401.
- `POST /api/auth/logout`: deletes the session, clears the cookie, 204.
- `POST /api/auth/email` with `{email, path}`: emails a login link to that post from
  `login@rwmt.me`, whether or not the address has an account, and always answers 204 so it can't
  reveal who does. An address with 3 unused links (login or confirm) gets no more until one is used
  or expires, so an inbox can't be flooded; a link whose email fails to send is deleted. Addresses
  are trimmed and lowercased everywhere they are stored or compared.
- `POST /api/auth/redeem` with `{token, username?}`: a confirm link sets that account's email and
  logs it in, 200 `{me}`, or 409 `{taken: "email"}` if a verified account got the address first. A
  login link to an address with an account logs in, 200 `{me}`. One without answers 409
  `{needUsername: true}` and leaves the link usable; retried with a free username it makes the
  account (409 `{taken: true}` if not free). A spent, expired or unknown token is 400.
- `POST /api/auth/password` with `{password}`: sets or changes the logged-in user's password and
  ends the account's other sessions (this one stays), 204.

`signup`, `login`, `email` and `redeem` share a per-IP rate limit, the `AUTH_LIMIT` binding in
`wrangler.jsonc` (10 a minute), answering 429 past it. Its counters are per Cloudflare location and
approximate, so it slows a password guesser rather than capping one exactly.

**Email.** Each new comment not by an admin emails Robbie through the `EMAIL` binding (`notify` in
`api.js`, sent after the response so the commenter doesn't wait), from `comments@rwmt.me` to
`NOTIFY_EMAIL` in `wrangler.jsonc`. Login links go out the same way to whatever address was given. A
failed send is logged with `console.error` and the request still succeeds. The account-side setup is
in `/docs/cloudflare-hosting.md`.

Rejections are the same as analytics', plus 400 for an empty or over-long comment, a missing `body`,
a missing or non-string `as`, a bad `parent`, `id`, `value`, username, password or email, or a path
that isn't a post; 401 for no session; 403 for a reserved or registered anonymous name, someone
else's comment, your own comment's vote, or a banned user; 404 for an unknown comment id; 409
`{identity: true}` for a comment whose `as` doesn't match the session; 413 over 2 KB for the auth
endpoints.

## Schema

`migrations/0001_analytics.sql`, `0002_comments.sql`, `0003_accounts.sql` and `0004_reads.sql`. Days
are UTC `YYYY-MM-DD`; timestamps are UTC ISO 8601.

- `views (day, path, referrer, count)`: referrer is a hostname without `www.`, `''` for none,
  `internal` for the site itself.
- `visitors (day, path, visitor)`: one row per visitor per page per day, so unique visitors is
  `COUNT(*)`.
- `likes (day, path, visitor)`: the key caps likes at one per visitor per page per day.
- `reads (id, day, path, referrer, seconds, depth)`: one row per page load that reported its reading
  (`POST /api/read`). `id` is the load's random id, unrelated to `visitor`.
- `salts (day, salt)`: `visitor` is the first 16 bytes of SHA-256 over that day's random salt + IP +
  User-Agent. The first request of a UTC day creates the salt and deletes older ones, so a hash
  can't be recomputed later or matched across days. Raw IPs and user agents are never stored.
- `comments (id, path, name, body, created, author, visitor, parent_id, user_id, score, edited, deleted)`:
  `user_id` NULL is anonymous; for an account `name` holds a copy of the username. `author = 1` is
  an admin's comment or a legacy author-key one. `visitor` is the same daily hash, never sent to a
  browser; it is there so one spammer's comments from one day can be deleted together.
- `users (id, username, email, password_hash, created, admin, banned)`: `username` and `email` are
  unique in any case (`COLLATE NOCASE`); `email` is verified only, stored lowercased. No
  `password_hash`: a login-link-only account.
- `sessions (token_hash, user_id, created, expires)` and
  `login_links (token_hash, email, user_id, expires)`: hashes only. A `login_links.user_id` makes it
  a confirm link for that user's signup email; NULL is a login link. Expired rows are swept when new
  ones are made.
- `votes (comment_id, user_id, value)`: one per user per comment, value -1 or 1.

D1 enforces the foreign keys, so a comment with replies or votes can't be hard-deleted. Soft-delete
it instead.

## Commands

Run from the repo root. `wrangler` is a global install (not in `package.json`) and needs
`CLOUDFLARE_API_TOKEN` for anything remote.

- `npm test`: `worker.test.js` boots `wrangler dev` on a spare port with a throwaway local D1 and
  checks counting, comments, accounts, votes, validation and the video 206. It uses real pages
  (`/dateme/`, `/blog/a-touch-feral/` and its video, and a dozen more posts for comments), so run
  `npm run build` first. Locally the `EMAIL` binding sends nothing: wrangler prints each email's
  headers to its log and writes its text to a temp file whose path it prints, which is how the test
  reads login links. Robbie's account logs in that way, by a login link to its seeded email.
  wrangler dev simulates the rate limit and passes a client's `CF-Connecting-IP` through, so each
  auth request in the test comes from its own made-up IP. There are no tests for the browser side
  (`/hit.js`, `/comments.js`): Robbie deleted the fake-DOM ones on Nov 29, 2026. Check those in a
  real browser against `wrangler dev`.
- `npm run stats`: views and visitors per page for the last 7 and 30 days, top referrers overall and
  for `/dateme/`, likes per post, and the 20 newest comments, read from the remote D1 (`stats.js`).
- Delete a comment without a browser (soft, like the Delete button):
  `wrangler d1 execute personal-website --remote --command="UPDATE comments SET deleted = 1, name = '', body = '' WHERE id = 12"`.
  Everything one visitor posted that day: the same `UPDATE` with
  `WHERE visitor = (SELECT visitor FROM comments WHERE id = 12)`.
- Ban an account: `UPDATE users SET banned = 1 WHERE username = 'Spammer'`.
- New migration: add `migrations/000N_name.sql`, then
  `wrangler d1 migrations apply personal-website --remote` before deploying code that needs it.
- Deploy: pushing to `main` deploys the committed files (see `/docs/cloudflare-hosting.md`). By
  hand: `npm run build && wrangler deploy`, which uploads the working tree as it is, uncommitted
  changes included.
- Ad-hoc query:
  `wrangler d1 execute personal-website --remote --command="SELECT * FROM views ORDER BY day DESC LIMIT 20"`.
