// The site's write endpoints, plus the one read (comments). hit.js and comments.js (repo
// root) are the only intended callers. These are public write endpoints, so a request is
// validated hard before anything is written. Analytics stores only aggregates: no cookies,
// no raw IPs, no user agents. The schema is in migrations/.
//
//   POST /api/hit, /api/like     page views and likes (hit.js)
//   POST /api/read               a page view's engaged seconds and scroll depth (hit.js)
//   GET  /api/likes?path=        a post's like count, once it's over SHOW_LIKES_OVER (hit.js)
//   GET  /api/comments?path=     the viewer ({me}) and a post's comments, oldest first
//   POST /api/comment            add a comment or reply; emails Robbie
//   POST /api/comment/edit       edit your own
//   POST /api/comment/delete     soft-delete your own, or any as an admin
//   POST /api/vote               +1 / -1 / 0 on someone else's comment
//   POST /api/auth/signup        username + password (+ email) account; starts a session
//   POST /api/auth/login         username or email + password
//   POST /api/auth/logout
//   POST /api/auth/email         email a one-time login link
//   POST /api/auth/redeem        trade that link's token for a session
//   POST /api/auth/password      set or change the logged-in user's password

import MarkdownIt from "markdown-it";

const MAX_BODY = 512; // a real body is {"path":"/blog/<slug>/","referrer":"<hostname>"}
const MAX_AUTH_BODY = 2048; // a 200-character password plus a username or email, JSON-escaped
const MAX_COMMENT_BODY = 32 * 1024; // room for a 5,000-character comment once JSON-escaped
const MAX_NAME = 40; // comments.js and the form's maxlength (build.js) use the same caps
const MAX_COMMENT = 5000;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
// Every page is a directory index ("/", "/blog/", "/blog/<slug>/"). Anything else (assets,
// "..", "//other-host/", query strings) is refused before the asset store is even asked.
const PAGE_PATH = /^\/([\w-]+\/)*$/;
const POST_PATH = /^\/blog\/[\w-]+\/$/; // comments are on posts only
const HOSTNAME = /^[a-z0-9.-]{0,253}$/;
const READ_ID = /^[0-9a-f]{32}$/; // hit.js: 16 random bytes per page load, hex
// A read's seconds are capped rather than refused: a tab left open and fidgeted with for
// hours is a real (if odd) reader, not junk. The digest reports medians, which this can't move.
const MAX_READ_SECONDS = 3 * 60 * 60;
const USERNAME = /^[A-Za-z0-9_-]{2,30}$/;
// Stricter than RFC 5322 on purpose: the address goes into an email's To header, so no
// quotes, spaces, brackets or commas. Real addresses outside this are vanishingly rare.
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// Crawlers mostly don't run JS, so this only has to catch the obvious ones that do, plus
// scripts. "http" covers the "+http://..." in bot UAs and most HTTP libraries.
const BOT = /bot|crawl|spider|headless|http|curl|wget|python/i;
// Robbie's name, once a name is lowercased and stripped to letters: "Robbie",
// "robbie thompson", "Robbie W. M. Thompson". His account owns "Robbie"; this stops anyone
// registering or typing a lookalike. Lookalike letters get past it; the author badge
// (an admin account) is what can't be faked.
const RESERVED_NAME = /^robbie(w?m?thompson)?$/;
// 100,000 is the most PBKDF2 iterations Workers' WebCrypto allows.
const PBKDF2_ITERATIONS = 100000;
const SESSION_SECONDS = 365 * 24 * 60 * 60;
const LINK_MINUTES = 30;
// Unused login and confirm links one address can have at once. Past it, /api/auth/email
// and signup quietly send nothing, so nobody can mailbomb an inbox: at most this many
// emails per LINK_MINUTES.
const MAX_OPEN_LINKS = 3;
// A post's like count stays private (and hit.js shows a gag number) until it passes this.
const SHOW_LIKES_OVER = 5;

export async function api(request, env, ctx) {
  const url = new URL(request.url);
  switch (url.pathname) {
    case "/api/hit":
    case "/api/like":
      return count(request, url, env);
    case "/api/read":
      return read(request, url, env);
    case "/api/likes":
      return likeCount(request, url, env);
    case "/api/comments":
      return listComments(request, url, env);
    case "/api/comment":
      return addComment(request, url, env, ctx);
    case "/api/comment/edit":
      return editComment(request, url, env);
    case "/api/comment/delete":
      return deleteComment(request, url, env);
    case "/api/vote":
      return vote(request, url, env);
    case "/api/auth/signup":
      return signup(request, url, env, ctx);
    case "/api/auth/login":
      return login(request, url, env);
    case "/api/auth/logout":
      return logout(request, url, env);
    case "/api/auth/email":
      return emailLink(request, url, env, ctx);
    case "/api/auth/redeem":
      return redeem(request, url, env);
    case "/api/auth/password":
      return setPassword(request, url, env);
  }
  return status(404);
}

// The checks every write shares. Returns the parsed JSON body (null if it isn't JSON), or
// the Response that turns the request away.
async function posted(request, url, maxBody) {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!sameOrigin(request, url)) return status(403);
  if (BOT.test(request.headers.get("User-Agent") || "bot")) return status(403); // no UA at all: also a bot

  // Content-Length turns away a big upload before reading it; the length check after
  // covers a missing or wrong header.
  if (Number(request.headers.get("Content-Length")) > maxBody) return status(413);
  const text = await request.text();
  if (text.length > maxBody) return status(413);
  return parseJson(text);
}

async function count(request, url, env) {
  const isLike = url.pathname === "/api/like";
  const body = await posted(request, url, MAX_BODY);
  if (body instanceof Response) return body;
  const referrer = isLike ? "" : referrerBucket(body?.referrer, url);
  if (referrer === null || !(await isPage(body?.path, url, env))) return status(400);

  const day = today();
  const visitor = await visitorHash(request, await dailySalt(env.DB, day));
  // visitors and likes have the same shape: at most one row per visitor per page per day.
  const key = [day, body.path, visitor];
  const once = (table) =>
    env.DB.prepare(`INSERT OR IGNORE INTO ${table} (day, path, visitor) VALUES (?, ?, ?)`).bind(
      ...key,
    );
  if (isLike) {
    await once("likes").run();
  } else {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO views (day, path, referrer, count) VALUES (?, ?, ?, 1) " +
          "ON CONFLICT (day, path, referrer) DO UPDATE SET count = count + 1",
      ).bind(day, body.path, referrer),
      once("visitors"),
    ]);
  }
  return status(204);
}

// hit.js reports a page load's reading each time the tab is hidden, so one load can report
// several times; the row keeps the largest seconds and depth it was sent. The first report
// fixes day, path and referrer, so a load read across midnight UTC stays on its first day.
async function read(request, url, env) {
  const body = await posted(request, url, MAX_BODY);
  if (body instanceof Response) return body;
  const referrer = referrerBucket(body?.referrer, url);
  const { id, seconds, depth } = body ?? {};
  if (
    referrer === null ||
    typeof id !== "string" ||
    !READ_ID.test(id) ||
    !Number.isInteger(seconds) ||
    seconds < 0 ||
    !Number.isInteger(depth) ||
    depth < 0 ||
    depth > 100 ||
    !(await isPage(body.path, url, env))
  )
    return status(400);
  await env.DB.prepare(
    "INSERT INTO reads (id, day, path, referrer, seconds, depth) VALUES (?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT (id) DO UPDATE SET seconds = MAX(seconds, excluded.seconds), " +
      "depth = MAX(depth, excluded.depth)",
  )
    .bind(id, today(), body.path, referrer, Math.min(seconds, MAX_READ_SECONDS), depth)
    .run();
  return status(204);
}

// {count: n} once a post has more than SHOW_LIKES_OVER likes, {count: null} until then, so
// the small numbers never leave the database. A row is one visitor's like on one day, and a
// visitor's hash changes daily, so someone who clears localStorage and likes again a day later
// counts twice. Rare enough not to matter.
async function likeCount(request, url, env) {
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const path = url.searchParams.get("path") || "";
  if (!POST_PATH.test(path)) return status(400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM likes WHERE path = ?")
    .bind(path)
    .first();
  return json({ count: n > SHOW_LIKES_OVER ? n : null });
}

// --- comments ---
// Anyone can comment, with or without an account, and it is public at once. An anonymous
// comment is plain text: stored as typed, sent as JSON, and put on the page with
// textContent (comments.js), so it can't carry markup or a link, which is what makes it
// worthless to link spammers. An account's comment is "verified" (the name is the
// username, which nobody else can post under) and is markdown, rendered here by `md`.
// An anonymous name is whatever was typed, minus Robbie's and any username.

// The one place user text becomes HTML. html: false escapes any raw HTML in the source,
// which is the whole safety model, and markdown-it's default validateLink drops
// javascript:, vbscript:, file: and most data: links. No images (tracking pixels), and no
// tables, which a comment doesn't need. Headings are on; blog.css shrinks them to comment size.
const md = new MarkdownIt({ html: false, linkify: true, typographer: false }).disable([
  "image",
  "table",
]);
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
  tokens[i].attrSet("rel", "nofollow ugc noopener"); // nofollow ugc: no SEO value for spammers
  tokens[i].attrSet("target", "_blank");
  return self.renderToken(tokens, i, options);
};

// One comment as the API sends it. ?1 is the viewer's user id (NULL when logged out),
// which fills in `mine` and `vote`. The join gives an account comment its username.
// A legacy comment Robbie posted with the old author key (author = 1, no user_id) counts
// as verified, since the key proved who wrote it, but stays plain text like it was written.
const COMMENT_SELECT = `
  SELECT c.id, c.parent_id AS parent, COALESCE(u.username, c.name) AS name, c.body, c.created,
    c.edited, c.author = 1 OR COALESCE(u.admin, 0) = 1 AS author,
    c.user_id IS NOT NULL OR c.author = 1 AS verified, c.user_id IS NOT NULL AS markdown,
    c.score, c.deleted, COALESCE(c.user_id = ?1, 0) AS mine, COALESCE(v.value, 0) AS vote
  FROM comments c
  LEFT JOIN users u ON u.id = c.user_id
  LEFT JOIN votes v ON v.comment_id = c.id AND v.user_id = ?1`;

// SQLite hands booleans back as 0/1. A deleted comment keeps its place in the thread (its
// replies hang off it) but nothing of what it said, including who said it. `html` is the
// rendered markdown for an account's comment, null for plain text; `body` is always the
// source, which the edit box starts from.
const shape = ({ markdown, ...c }) => ({
  ...c,
  name: c.deleted ? "" : c.name,
  html: markdown && !c.deleted ? md.render(c.body) : null,
  author: !!c.author,
  verified: !!c.verified,
  deleted: !!c.deleted,
  mine: !!c.mine,
});

const getComment = async (env, id, user) =>
  shape(
    await env.DB.prepare(`${COMMENT_SELECT} WHERE c.id = ?2`)
      .bind(user?.id ?? null, id)
      .first(),
  );

// Flat and oldest first; comments.js builds the tree and sorts it. Per viewer, so the
// response is never cached (json() sends no-store).
async function listComments(request, url, env) {
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const path = url.searchParams.get("path") || "";
  if (!POST_PATH.test(path)) return status(400);
  const user = await viewer(request, env);
  const { results } = await env.DB.prepare(`${COMMENT_SELECT} WHERE c.path = ?2 ORDER BY c.id`)
    .bind(user?.id ?? null, path)
    .all();
  return json({ me: me(user), comments: results.map(shape) });
}

async function addComment(request, url, env, ctx) {
  const body = await posted(request, url, MAX_COMMENT_BODY);
  if (body instanceof Response) return body;
  const name = body?.name ?? "";
  if (typeof name !== "string" || typeof body?.body !== "string") return status(400);
  const text = cleanText(body.body);
  if (!text || !POST_PATH.test(body.path) || !(await isPage(body.path, url, env)))
    return status(400);

  // `as` is who the form said you'd post as: a username, or null for anonymous. If the
  // session changed since the page drew the form (logged out or in from another tab, or
  // the cookie expired), refuse rather than post under an identity the person didn't see.
  if (body.as === undefined || (body.as !== null && typeof body.as !== "string"))
    return status(400);
  const user = await viewer(request, env);
  if ((user?.username ?? null) !== body.as) return json({ identity: true }, 409);
  if (user?.banned) return status(403);
  let shownName = user?.username;
  if (!user) {
    shownName = name.trim().replace(/\s+/g, " "); // one line
    if (shownName.length > MAX_NAME) return status(400);
    // The default is exempt from the username check: "anonymous" can't be registered.
    if (!shownName) shownName = "Anonymous";
    else if (isReserved(shownName) || (await isUsername(env, shownName))) return status(403);
  }

  // A reply hangs off a live comment on the same post. Otherwise a reply could be planted
  // under another post's thread, or under a [deleted] placeholder.
  const parent = body.parent ?? null;
  if (parent !== null) {
    if (!Number.isInteger(parent)) return status(400);
    const above = await env.DB.prepare("SELECT path, deleted FROM comments WHERE id = ?")
      .bind(parent)
      .first();
    if (!above || above.path !== body.path || above.deleted) return status(400);
  }

  const visitor = await visitorHash(request, await dailySalt(env.DB, today()));
  const id = await env.DB.prepare(
    "INSERT INTO comments (path, parent_id, user_id, name, body, created, author, visitor) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  )
    .bind(
      body.path,
      parent,
      user?.id ?? null,
      shownName, // for an account, a copy of the username: stats.js and ad-hoc queries read it
      text,
      new Date().toISOString(),
      user?.admin ? 1 : 0,
      visitor,
    )
    .first("id");
  const comment = await getComment(env, id, user);
  // The comment is saved whether or not the email goes out, and the commenter doesn't wait for it.
  if (!user?.admin) ctx.waitUntil(notify(env, url, body.path, comment));
  return json(comment, 201);
}

async function editComment(request, url, env) {
  const body = await posted(request, url, MAX_COMMENT_BODY);
  if (body instanceof Response) return body;
  const user = await viewer(request, env);
  if (!user) return status(401);
  if (user.banned) return status(403);
  if (!Number.isInteger(body?.id) || typeof body.body !== "string") return status(400);
  const text = cleanText(body.body);
  if (!text) return status(400);

  // The ownership check is in the UPDATE itself, so nothing can change between check and write.
  const { meta } = await env.DB.prepare(
    "UPDATE comments SET body = ?, edited = ? WHERE id = ? AND user_id = ? AND deleted = 0",
  )
    .bind(text, new Date().toISOString(), body.id, user.id)
    .run();
  if (meta.changes === 0) {
    const exists = await env.DB.prepare("SELECT 1 FROM comments WHERE id = ?")
      .bind(body.id)
      .first();
    return status(exists ? 403 : 404); // someone else's, or deleted
  }
  return json(await getComment(env, body.id, user));
}

// Soft delete: the row stays so its replies keep their place under a [deleted]
// placeholder, and so do its votes. Hard-deleting a comment with replies or votes would
// fail anyway: D1 enforces the foreign keys.
async function deleteComment(request, url, env) {
  const body = await posted(request, url, MAX_BODY);
  if (body instanceof Response) return body;
  const user = await viewer(request, env);
  if (!user) return status(401);
  if (!Number.isInteger(body?.id)) return status(400);
  const row = await env.DB.prepare("SELECT user_id FROM comments WHERE id = ?")
    .bind(body.id)
    .first();
  if (!row) return status(404);
  // An anonymous comment (user_id NULL) is no one's, so only an admin can delete it.
  if (!user.admin && row.user_id !== user.id) return status(403);
  await env.DB.prepare("UPDATE comments SET deleted = 1, name = '', body = '' WHERE id = ?")
    .bind(body.id)
    .run();
  return status(204);
}

async function vote(request, url, env) {
  const body = await posted(request, url, MAX_BODY);
  if (body instanceof Response) return body;
  const user = await viewer(request, env);
  if (!user) return status(401);
  if (user.banned) return status(403);
  if (!Number.isInteger(body?.id) || ![-1, 0, 1].includes(body.value)) return status(400);
  const row = await env.DB.prepare("SELECT user_id, deleted FROM comments WHERE id = ?")
    .bind(body.id)
    .first();
  if (!row || row.deleted) return status(404);
  if (row.user_id === user.id) return status(403);

  // score is a cache of SUM(votes.value), recomputed in the same transaction as the vote
  // rather than incremented, so it can't drift.
  const [, rescored] = await env.DB.batch([
    body.value
      ? env.DB.prepare(
          "INSERT INTO votes (comment_id, user_id, value) VALUES (?, ?, ?) " +
            "ON CONFLICT (comment_id, user_id) DO UPDATE SET value = excluded.value",
        ).bind(body.id, user.id, body.value)
      : env.DB.prepare("DELETE FROM votes WHERE comment_id = ? AND user_id = ?").bind(
          body.id,
          user.id,
        ),
    env.DB.prepare(
      "UPDATE comments SET score = (SELECT COALESCE(SUM(value), 0) FROM votes WHERE comment_id = ?1) " +
        "WHERE id = ?1 RETURNING score",
    ).bind(body.id),
  ]);
  return json({ score: rescored.results[0].score });
}

// A comment keeps its line breaks, but not runs of blank lines. "" if empty or too long.
function cleanText(raw) {
  const text = raw
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > MAX_COMMENT ? "" : text;
}

// NFKC folds fullwidth and other compatibility letters to the plain ones first.
const isReserved = (name) =>
  RESERVED_NAME.test(
    name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^a-z]/g, ""),
  );

// users.username is COLLATE NOCASE, so this matches "ada" against "Ada".
const isUsername = async (env, name) =>
  !!(await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(name).first());

// Tell Robbie. The recipient is NOTIFY_EMAIL (wrangler.jsonc) and the subject holds only
// the path, which POST_PATH has already checked, so nothing a commenter sends reaches a
// header. A failed send is logged, never surfaced.
async function notify(env, url, path, comment) {
  const who = comment.verified ? comment.name : `${comment.name} (unverified)`;
  const reply = comment.parent ? `, in reply to #${comment.parent}` : "";
  const text = [
    `${who} commented on ${url.origin}${path}#comments${reply}`,
    "",
    comment.body,
    "",
    "To delete it, log in on the post and press Delete, or run:",
    `wrangler d1 execute personal-website --remote --command="UPDATE comments SET deleted = 1, name = '', body = '' WHERE id = ${comment.id}"`,
  ].join("\n");
  try {
    await env.EMAIL.send({
      to: env.NOTIFY_EMAIL,
      from: `comments@${url.hostname}`,
      subject: `New comment on ${path}`,
      text,
    });
  } catch (err) {
    console.error("comment email failed:", err.code, err.message);
  }
}

// --- accounts ---
// A session is a random token in an HttpOnly cookie; the database keeps only its SHA-256,
// so a leaked database can't be replayed as anyone's session. Same for login links.
// Every auth POST goes through posted(), so the same-origin check is the CSRF defence;
// SameSite=Lax on the cookie is a second one.

const USER_COLUMNS = "id, username, admin, banned";
const me = (user) => (user ? { id: user.id, username: user.username, admin: !!user.admin } : null);

const sid = (request) => /(?:^|;\s*)sid=([\w-]+)/.exec(request.headers.get("Cookie") || "")?.[1];

// The logged-in user (USER_COLUMNS) behind the request's sid cookie, or null.
async function viewer(request, env) {
  const token = sid(request);
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.id, u.username, u.admin, u.banned FROM sessions s JOIN users u ON u.id = s.user_id " +
      "WHERE s.token_hash = ? AND s.expires > ?",
  )
    .bind(await sha256(token), new Date().toISOString())
    .first();
}

// Start a session for `user` and answer {me, ...extra} with its cookie. The cookie is scoped to
// /api/, the only place that reads it, so static page loads don't carry it.
async function loggedIn(env, user, code = 200, extra = {}) {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires <= ?").bind(now.toISOString()), // housekeeping
    env.DB.prepare(
      "INSERT INTO sessions (token_hash, user_id, created, expires) VALUES (?, ?, ?, ?)",
    ).bind(await sha256(token), user.id, now.toISOString(), expires),
  ]);
  return json({ me: me(user), ...extra }, code, {
    "Set-Cookie": `sid=${token}; HttpOnly; Secure; SameSite=Lax; Path=/api/; Max-Age=${SESSION_SECONDS}`,
  });
}

// The Workers rate-limit binding (wrangler.jsonc), keyed by IP. Its counters are per
// Cloudflare location and approximate, so it slows a password guesser down rather than
// capping one exactly. With no binding (an old local config) nothing is limited.
async function limited(request, env) {
  if (!env.AUTH_LIMIT) return false;
  const key = request.headers.get("CF-Connecting-IP") || "";
  return !(await env.AUTH_LIMIT.limit({ key })).success;
}

// null if `name` may be registered, else "invalid" (400) or "taken" (409). Reserved names
// count as taken: from the outside, that is what they are. "anonymous" is taken too, so
// an anonymous comment's default name never collides with an account.
async function usernameProblem(env, name) {
  if (typeof name !== "string" || !USERNAME.test(name)) return "invalid";
  if (isReserved(name) || name.toLowerCase() === "anonymous") return "taken";
  return (await isUsername(env, name)) ? "taken" : null;
}

// Addresses are stored and compared trimmed and lowercased everywhere, so the cap on open
// links and the users lookup can't be dodged by "A@x.org" vs "a@x.org". (The local part
// is case-sensitive in theory; no real mail provider treats it so.) null if not an address.
function normalEmail(raw) {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}
const validPassword = (password) =>
  typeof password === "string" &&
  password.length >= MIN_PASSWORD &&
  password.length <= MAX_PASSWORD;
const isUnique = (err) => /UNIQUE constraint failed/.test(err?.message);

// An email given at signup isn't the account's yet: anyone can type anyone's address.
// It is emailed a confirm link (a login_links row carrying the new user's id), and only
// redeeming that sets users.email. Until then it can't log in or receive login links for
// this account. `path` is the post the confirm link opens, where comments.js redeems it.
async function signup(request, url, env, ctx) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  if (await limited(request, env)) return status(429);
  const email = body?.email ? normalEmail(body.email) : null; // "" means none given
  if (!validPassword(body?.password) || (body.email && !email)) return status(400);
  if (email && (!POST_PATH.test(body.path) || !(await isPage(body.path, url, env))))
    return status(400);
  const problem = await usernameProblem(env, body.username);
  if (problem === "invalid") return status(400);
  if (problem) return json({ taken: "username" }, 409);
  if (email && (await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()))
    return json({ taken: "email" }, 409);

  let user;
  try {
    user = await env.DB.prepare(
      "INSERT INTO users (username, password_hash, created) VALUES (?, ?, ?) " +
        `RETURNING ${USER_COLUMNS}`,
    )
      .bind(body.username, await hashPassword(body.password), new Date().toISOString())
      .first();
  } catch (err) {
    // Lost a race with another signup between the check above and here.
    if (!isUnique(err)) throw err;
    return json({ taken: "username" }, 409);
  }
  if (email) {
    const link = await makeLink(env, url, email, body.path, user.id);
    if (link)
      ctx.waitUntil(
        mailLink(env, url, link, `Confirm your email on ${url.hostname}`, [
          `Confirm this address for your account ${user.username} on ${url.hostname}:`,
        ]),
      );
  }
  return loggedIn(env, user, 201, email ? { emailPending: true } : {});
}

// `username` may also be the account's email: usernames can't contain "@", so one lookup
// serves both. A login-link-only account (no password_hash) can't log in this way.
async function login(request, url, env) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  if (await limited(request, env)) return status(429);
  if (typeof body?.username !== "string" || typeof body.password !== "string") return status(400);
  const user = await env.DB.prepare(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE username = ? OR email = ?`,
  )
    .bind(body.username.trim(), body.username.trim().toLowerCase())
    .first();
  if (!user?.password_hash || !(await checkPassword(body.password, user.password_hash)))
    return status(401);
  return loggedIn(env, user);
}

async function logout(request, url, env) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  const token = sid(request);
  if (token)
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await sha256(token))
      .run();
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": "sid=; HttpOnly; Secure; SameSite=Lax; Path=/api/; Max-Age=0" },
  });
}

// Email a one-time login link, whether or not the address has an account (redeem makes
// one if not), and always answer 204, so this can't be used to learn who has an account.
// The token rides in the URL fragment: browsers never send a fragment to a server, so it
// stays out of server logs, and a mail scanner that prefetches links can't spend it.
// comments.js on that post reads it and POSTs it to /api/auth/redeem.
async function emailLink(request, url, env, ctx) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  if (await limited(request, env)) return status(429);
  const email = normalEmail(body?.email);
  if (!email || !POST_PATH.test(body.path) || !(await isPage(body.path, url, env)))
    return status(400);
  const link = await makeLink(env, url, email, body.path, null);
  if (link)
    ctx.waitUntil(
      mailLink(env, url, link, `Log in to ${url.hostname}`, [
        `Here is your link to log in to ${url.hostname}:`,
      ]),
    );
  return status(204);
}

// Store a link for `email` and return {email, tokenHash, href}, or null if the address
// already has MAX_OPEN_LINKS unused ones, so nobody can flood an inbox. The cap is a
// condition on the INSERT itself, so two requests racing can't both squeeze past it.
// userId set: the link confirms that user's signup email (see signup and redeem).
async function makeLink(env, url, email, path, userId) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + LINK_MINUTES * 60 * 1000).toISOString();
  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM login_links WHERE expires <= ?").bind(now), // housekeeping
    env.DB.prepare(
      "INSERT INTO login_links (token_hash, email, user_id, expires) SELECT ?1, ?2, ?3, ?4 " +
        "WHERE (SELECT COUNT(*) FROM login_links WHERE email = ?2 AND expires > ?5) < ?6",
    ).bind(tokenHash, email, userId, expires, now, MAX_OPEN_LINKS),
  ]);
  if (inserted.meta.changes !== 1) return null;
  return { email, tokenHash, href: `${url.origin}${path}#login=${token}` };
}

// Send a link made by makeLink. The address passed normalEmail, so it can't smuggle
// anything into a header. If the send fails the link is deleted, so a bounced address
// doesn't keep a slot under the cap for 30 minutes. Exported for worker.test.js, which
// can't make wrangler dev's local send_email fail.
export async function mailLink(env, url, link, subject, intro) {
  const text = [
    ...intro,
    "",
    link.href,
    "",
    `It works once, within ${LINK_MINUTES} minutes. If you didn't ask for it, ignore this email.`,
  ].join("\n");
  try {
    await env.EMAIL.send({ to: link.email, from: `login@${url.hostname}`, subject, text });
  } catch (err) {
    console.error("login email failed:", err.code, err.message);
    await env.DB.prepare("DELETE FROM login_links WHERE token_hash = ?").bind(link.tokenHash).run();
  }
}

// Trade a login link's token for a session. A confirm link (user_id set) gives that user
// the address, unless a verified account claimed it meanwhile, and logs them in. A login
// link's address with an account logs into it. An address without one becomes a new
// account, which needs a username: the first try answers 409 {needUsername} and leaves
// the link usable for the retry with one.
async function redeem(request, url, env) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  if (await limited(request, env)) return status(429);
  if (typeof body?.token !== "string") return status(400);
  const tokenHash = await sha256(body.token);
  const now = new Date().toISOString();
  const link = await env.DB.prepare(
    "SELECT email, user_id FROM login_links WHERE token_hash = ? AND expires > ?",
  )
    .bind(tokenHash, now)
    .first();
  if (!link) return status(400);
  if (link.user_id !== null) return confirmEmail(env, link, tokenHash);

  let user = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`)
    .bind(link.email)
    .first();
  if (user) {
    // The DELETE is what spends the link, so of two redeems racing, only one gets a row back.
    const spent = await env.DB.prepare("DELETE FROM login_links WHERE token_hash = ? RETURNING 1")
      .bind(tokenHash)
      .first();
    if (!spent) return status(400);
    return loggedIn(env, user);
  }

  if (body.username === undefined) return json({ needUsername: true }, 409);
  const problem = await usernameProblem(env, body.username);
  if (problem === "invalid") return status(400);
  if (problem) return json({ taken: true }, 409);
  // One transaction: the account is made only if the link is still unspent, and the link
  // is spent only if the account was made (a UNIQUE failure rolls back both).
  try {
    const [made] = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO users (username, email, created) " +
          "SELECT ?, email, ? FROM login_links WHERE token_hash = ? AND expires > ? " +
          `RETURNING ${USER_COLUMNS}`,
      ).bind(body.username, now, tokenHash, now),
      env.DB.prepare("DELETE FROM login_links WHERE token_hash = ?").bind(tokenHash),
    ]);
    user = made.results[0];
  } catch (err) {
    if (!isUnique(err)) throw err;
    return json({ taken: true }, 409); // the username went between the check and here
  }
  if (!user) return status(400); // spent by a racing redeem
  return loggedIn(env, user);
}

async function confirmEmail(env, link, tokenHash) {
  const spent = await env.DB.prepare("DELETE FROM login_links WHERE token_hash = ? RETURNING 1")
    .bind(tokenHash)
    .first();
  if (!spent) return status(400);
  // The NOT EXISTS keeps this from throwing on the UNIQUE email when someone else verified
  // the address first; then no row changes. Re-confirming your own address is a no-op.
  const { meta } = await env.DB.prepare(
    "UPDATE users SET email = ?1 WHERE id = ?2 " +
      "AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?1 AND id != ?2)",
  )
    .bind(link.email, link.user_id)
    .run();
  if (meta.changes === 0) return json({ taken: "email" }, 409);
  const user = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`)
    .bind(link.user_id)
    .first();
  return loggedIn(env, user);
}

// Set or change the password. Also how a password is reset: log in with an emailed link,
// then set a new one here. Every other session of the account ends, so a reset after a
// stolen session or password locks the thief out; this browser stays logged in.
async function setPassword(request, url, env) {
  const body = await posted(request, url, MAX_AUTH_BODY);
  if (body instanceof Response) return body;
  const user = await viewer(request, env);
  if (!user) return status(401);
  if (!validPassword(body?.password)) return status(400);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(
      await hashPassword(body.password),
      user.id,
    ),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(
      user.id,
      await sha256(sid(request)),
    ),
  ]);
  return status(204);
}

// Stored as "pbkdf2$<iterations>$<salt>$<hash>" (base64url), so the iteration count can be
// raised later without breaking existing hashes.
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${base64url(salt)}$${base64url(hash)}`;
}

async function checkPassword(password, stored) {
  const [scheme, iterations, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2") return false;
  const got = await pbkdf2(password, unbase64url(salt), Number(iterations));
  const want = unbase64url(hash);
  // Constant time: every byte is compared whatever the first difference.
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

async function sha256(text) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unbase64url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const json = (data, code = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status: code,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

const today = () => new Date().toISOString().slice(0, 10); // UTC

const status = (code) => new Response(null, { status: code });

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Browsers put Origin on every POST, and newer ones add Sec-Fetch-Site. This stops other
// sites from making their visitors' browsers inflate the counts; it does not stop curl,
// which can forge both. Nothing can, short of a login.
function sameOrigin(request, url) {
  const site = request.headers.get("Sec-Fetch-Site");
  return request.headers.get("Origin") === url.origin && (!site || site === "same-origin");
}

// hit.js sends the hostname of document.referrer. Returns the bucket to count it under,
// or null if it isn't a hostname at all.
function referrerBucket(host, url) {
  if (typeof host !== "string" || !HOSTNAME.test(host)) return null;
  const bare = host.replace(/^www\./, "");
  return bare === url.hostname ? "internal" : bare;
}

// Only paths the asset store serves as an HTML page get counted, so the tables can't be
// filled with junk paths. It must be a plain 200: "/dateme" and "/dateme/index.html"
// answer with a redirect to "/dateme/", which keeps one page from splitting into three rows.
async function isPage(path, url, env) {
  if (typeof path !== "string" || !PAGE_PATH.test(path)) return false;
  const res = await env.ASSETS.fetch(new Request(url.origin + path, { method: "HEAD" }));
  return res.status === 200 && (res.headers.get("Content-Type") || "").startsWith("text/html");
}

// The salt is random, made on the first request of each UTC day, and the previous days'
// salts are deleted in the same breath. Once a salt is gone, that day's visitor hashes
// can't be recomputed from an IP, and can't be matched against any other day's.
async function dailySalt(db, day) {
  const read = () => db.prepare("SELECT salt FROM salts WHERE day = ?").bind(day).first("salt");
  const salt = await read();
  if (salt) return salt;
  await db.batch([
    // OR IGNORE: two first-requests can race; both then read back whichever salt won.
    db
      .prepare("INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)")
      .bind(day, hex(crypto.getRandomValues(new Uint8Array(16)))),
    db.prepare("DELETE FROM salts WHERE day < ?").bind(day),
  ]);
  return read();
}

async function visitorHash(request, salt) {
  const who = [
    salt,
    request.headers.get("CF-Connecting-IP"),
    request.headers.get("User-Agent"),
  ].join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(who));
  return hex(new Uint8Array(digest).slice(0, 16));
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
