// Integration tests for the Worker (`npm test`). They boot `wrangler dev` on a spare port
// against a throwaway local D1, so nothing here touches the deployed Worker or its data.
// Each test owns a page path (and its own usernames and client IP), which keeps the tests
// independent without wiping tables.

import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const OTHER_BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const VIDEO = "/blog/a-touch-feral/butter-haul.mp4";

const state = mkdtempSync(join(tmpdir(), "personal-website-d1-"));
let base, wrangler;
let log = ""; // wrangler dev's output: its local send_email binding prints each email there

function freePort() {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Query the same local D1 file the dev server writes to. Its JSON shows SQL NULL as the
// string "null", so test for NULL in the SQL (`x IS NULL`).
function db(sql) {
  const out = execFileSync(
    "wrangler",
    [
      "d1",
      "execute",
      "personal-website",
      "--local",
      "--persist-to",
      state,
      "--json",
      "--command",
      sql,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  return JSON.parse(out)[0].results;
}

// The auth endpoints share a per-IP rate limit (10 a minute) that the whole suite would
// blow through from one address. wrangler dev passes CF-Connecting-IP through from the
// client, so each auth request comes from a fresh made-up IP unless a test pins one.
let lastIp = 0;
const freshIp = () => `10.0.${lastIp >> 8}.${++lastIp & 255}`;

// A request as hit.js would send it; `headers` overrides (null deletes) for the rejection tests.
function post(endpoint, body, headers = {}) {
  const ip = endpoint.startsWith("/api/auth/") ? { "CF-Connecting-IP": freshIp() } : {};
  const all = {
    Origin: base,
    "Sec-Fetch-Site": "same-origin",
    "User-Agent": BROWSER,
    ...ip,
    ...headers,
  };
  for (const k of Object.keys(all)) if (all[k] === null) delete all[k];
  return fetch(base + endpoint, {
    method: "POST",
    headers: all,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

before(async () => {
  execFileSync(
    "wrangler",
    ["d1", "migrations", "apply", "personal-website", "--local", "--persist-to", state],
    {
      stdio: "ignore",
    },
  );
  // One narration in the local R2 bucket: any bytes will do, so the favicon stands in for an mp3.
  execFileSync(
    "wrangler",
    [
      "r2",
      "object",
      "put",
      "personal-website-listen/a-post.mp3",
      "--file",
      "favicon-32.png",
      "--local",
      "--persist-to",
      state,
    ],
    { stdio: "ignore" },
  );
  const [port, inspectorPort] = [await freePort(), await freePort()];
  base = `http://127.0.0.1:${port}`;
  wrangler = spawn(
    "wrangler",
    [
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      port,
      "--inspector-port",
      inspectorPort,
      "--persist-to",
      state,
    ],
    { stdio: ["ignore", "pipe", "pipe"], detached: true }, // detached: its own process group, so after() can kill workerd too
  );
  for (const stream of [wrangler.stdout, wrangler.stderr])
    stream.on("data", (chunk) => (log += chunk));
  for (let i = 0; i < 300; i++) {
    const up = await fetch(base + "/").then(
      (r) => r.ok,
      () => false,
    );
    if (up) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("wrangler dev did not come up");
});

// db() blocks the event loop for a second or more per call. If the dev server closes its
// idle keep-alive connection meanwhile, Node hasn't seen that yet when the next test
// starts, and its first fetch dies with ECONNRESET on the dead socket. One turn of the
// event loop lets Node notice and open a fresh connection.
beforeEach(() => new Promise((resolve) => setImmediate(resolve)));

after(() => {
  if (wrangler) process.kill(-wrangler.pid);
  rmSync(state, { recursive: true, force: true });
});

test("a hit counts one view", async () => {
  const res = await post("/api/hit", { path: "/dateme/", referrer: "" });
  assert.equal(res.status, 204);
  assert.deepEqual(db("SELECT path, referrer, count FROM views WHERE path = '/dateme/'"), [
    { path: "/dateme/", referrer: "", count: 1 },
  ]);
});

test("repeat hits from one visitor are views, not new unique visitors", async () => {
  await post("/api/hit", { path: "/blog/", referrer: "" });
  await post("/api/hit", { path: "/blog/", referrer: "" });
  assert.equal(db("SELECT SUM(count) AS n FROM views WHERE path = '/blog/'")[0].n, 2);
  assert.equal(db("SELECT COUNT(*) AS n FROM visitors WHERE path = '/blog/'")[0].n, 1);

  await post("/api/hit", { path: "/blog/", referrer: "" }, { "User-Agent": OTHER_BROWSER });
  assert.equal(db("SELECT SUM(count) AS n FROM views WHERE path = '/blog/'")[0].n, 3);
  assert.equal(db("SELECT COUNT(*) AS n FROM visitors WHERE path = '/blog/'")[0].n, 2);
});

test("referrers are bucketed by host: external, none, internal", async () => {
  // `wrangler dev` presents requests to the Worker under the host of the route in
  // wrangler.jsonc (the first one), so the site's own hostname is the real one even locally.
  for (const referrer of ["t.co", "t.co", "www.google.com", "", "rwmt.me"]) {
    assert.equal((await post("/api/hit", { path: "/", referrer })).status, 204);
  }
  assert.deepEqual(db("SELECT referrer, count FROM views WHERE path = '/' ORDER BY referrer"), [
    { referrer: "", count: 1 },
    { referrer: "google.com", count: 1 },
    { referrer: "internal", count: 1 },
    { referrer: "t.co", count: 2 },
  ]);
});

test("a like is recorded once per visitor per day", async () => {
  const path = "/blog/a-touch-feral/";
  assert.equal((await post("/api/like", { path })).status, 204);
  assert.equal((await post("/api/like", { path })).status, 204);
  assert.equal(db(`SELECT COUNT(*) AS n FROM likes WHERE path = '${path}'`)[0].n, 1);

  await post("/api/like", { path }, { "User-Agent": OTHER_BROWSER });
  assert.equal(db(`SELECT COUNT(*) AS n FROM likes WHERE path = '${path}'`)[0].n, 2);
  assert.equal(
    db(`SELECT COUNT(*) AS n FROM views WHERE path = '${path}'`)[0].n,
    0,
    "a like is not a view",
  );
});

test("a post's like count is shown only once it's over 5", async () => {
  const path = "/blog/ai-defection/";
  const likeCount = async () =>
    (await (await fetch(`${base}/api/likes?path=${path}`)).json()).count;
  // 5 likes from 5 different browsers (the visitor hash includes the User-Agent)
  for (let i = 0; i < 5; i++)
    await post("/api/like", { path }, { "User-Agent": `${BROWSER} like-count/${i}` });
  assert.equal(await likeCount(), null);
  await post("/api/like", { path }, { "User-Agent": `${BROWSER} like-count/5` });
  assert.equal(await likeCount(), 6);

  assert.equal((await fetch(`${base}/api/likes`)).status, 400, "no path");
  assert.equal((await fetch(`${base}/api/likes?path=/dateme/`)).status, 400, "not a post");
  assert.equal((await post(`/api/likes?path=${path}`, {})).status, 405, "POST");
});

test("a page load's reading keeps its largest seconds and depth", async () => {
  const id = "0123456789abcdef0123456789abcdef";
  const read = (seconds, depth, referrer = "kagi.com") =>
    post("/api/read", { id, path: "/blog/a-touch-feral/", referrer, seconds, depth });
  assert.equal((await read(12, 40)).status, 204);
  assert.equal((await read(30, 25)).status, 204, "scrolled back up: depth stays 40");
  assert.equal((await read(20, 100, "t.co")).status, 204, "the first report's referrer stays");
  assert.deepEqual(db(`SELECT path, referrer, seconds, depth FROM reads WHERE id = '${id}'`), [
    { path: "/blog/a-touch-feral/", referrer: "kagi.com", seconds: 30, depth: 100 },
  ]);

  const other = "fedcba9876543210fedcba9876543210";
  const hours = { id: other, path: "/dateme/", referrer: "", seconds: 99999, depth: 0 };
  assert.equal((await post("/api/read", hours)).status, 204);
  assert.equal(db(`SELECT seconds FROM reads WHERE id = '${other}'`)[0].seconds, 3 * 60 * 60);
});

test("bad reads are rejected and write nothing", async () => {
  const ok = {
    id: "00000000000000000000000000000000",
    path: "/projects/",
    referrer: "",
    seconds: 1,
    depth: 1,
  };
  const cases = [
    ["cross-origin", 403, { ...ok }, { Origin: "https://evil.example" }],
    ["short id", 400, { ...ok, id: "abc" }],
    ["uppercase id", 400, { ...ok, id: "0".repeat(31) + "A" }],
    ["fractional seconds", 400, { ...ok, seconds: 1.5 }],
    ["negative seconds", 400, { ...ok, seconds: -1 }],
    ["string depth", 400, { ...ok, depth: "50" }],
    ["depth over 100", 400, { ...ok, depth: 101 }],
    ["junk referrer", 400, { ...ok, referrer: "<script>" }],
    ["junk path", 400, { ...ok, path: "/no-such-page/" }],
  ];
  for (const [name, status, body, headers] of cases)
    assert.equal((await post("/api/read", body, headers)).status, status, name);
  assert.equal(db(`SELECT COUNT(*) AS n FROM reads WHERE id = '${ok.id}'`)[0].n, 0);
});

test("bad requests are rejected and write nothing", async () => {
  const ok = { path: "/projects/", referrer: "" }; // valid, so each case fails for its own reason only
  const cases = [
    ["cross-origin", 403, () => post("/api/hit", ok, { Origin: "https://evil.example" })],
    ["no Origin", 403, () => post("/api/hit", ok, { Origin: null })],
    ["cross-site fetch", 403, () => post("/api/hit", ok, { "Sec-Fetch-Site": "cross-site" })],
    ["cross-origin like", 403, () => post("/api/like", ok, { Origin: "https://evil.example" })],
    [
      "bot",
      403,
      () => post("/api/hit", ok, { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }),
    ],
    ["curl", 403, () => post("/api/hit", ok, { "User-Agent": "curl/8.7.1" })],
    ["oversized body", 413, () => post("/api/hit", { ...ok, pad: "x".repeat(5000) })],
    ["not JSON", 400, () => post("/api/hit", "path=/projects/")],
    ["JSON null", 400, () => post("/api/hit", "null")],
    ["junk referrer", 400, () => post("/api/hit", { path: "/projects/", referrer: "<script>" })],
    ["junk path", 400, () => post("/api/hit", { path: "/no-such-page/", referrer: "" })],
    ["junk like path", 400, () => post("/api/like", { path: "/no-such-page/" })],
    ["asset, not a page", 400, () => post("/api/hit", { path: "/blog.css", referrer: "" })],
    ["non-canonical page URL", 400, () => post("/api/hit", { path: "/projects", referrer: "" })],
    [
      "another origin's path",
      400,
      () => post("/api/hit", { path: "//evil.example/projects/", referrer: "" }),
    ],
    [
      "GET",
      405,
      () => fetch(base + "/api/hit", { headers: { Origin: base, "User-Agent": BROWSER } }),
    ],
    [
      "PUT",
      405,
      () => fetch(base + "/api/like", { method: "PUT", headers: { Origin: base }, body: "{}" }),
    ],
    ["unknown endpoint", 404, () => post("/api/stats", ok)],
    ["bare /api/", 404, () => fetch(base + "/api/")],
  ];
  for (const [name, status, send] of cases) assert.equal((await send()).status, status, name);

  const junk = "path LIKE '%projects%' OR path LIKE '%no-such-page%' OR path LIKE '%blog.css%'";
  for (const table of ["views", "visitors", "likes"]) {
    assert.equal(db(`SELECT COUNT(*) AS n FROM ${table} WHERE ${junk}`)[0].n, 0, table);
  }
});

test("visitors are stored as a daily salted hash, and old salts are deleted", async () => {
  const today = new Date().toISOString().slice(0, 10);
  assert.deepEqual(
    db("SELECT day FROM salts").map((r) => r.day),
    [today],
  );
  const before = db("SELECT visitor FROM visitors WHERE path = '/dateme/'")[0].visitor;
  assert.match(before, /^[0-9a-f]{32}$/);

  // Pretend a day went by: yesterday's salt is the only one left.
  db(`UPDATE salts SET day = '2000-01-01'`);
  await post("/api/hit", { path: "/dateme/", referrer: "" });
  assert.deepEqual(
    db("SELECT day FROM salts").map((r) => r.day),
    [today],
  );
  // Same browser, new salt: a different hash, so the two days cannot be linked.
  const hashes = db("SELECT visitor FROM visitors WHERE path = '/dateme/'").map((r) => r.visitor);
  assert.equal(hashes.length, 2);
});

// --- comments and accounts ---

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// A post's {me, comments} as the browser holding `cookie` sees it.
const comments = (path, cookie) =>
  fetch(`${base}/api/comments?path=${path}`, { headers: cookie ? { Cookie: cookie } : {} }).then(
    (r) => r.json(),
  );
const as = (cookie) => ({ Cookie: cookie });

// The session cookie a login response set, as a Cookie header value ("sid=...").
// Node's fetch has no cookie jar, and the cookie is Secure while wrangler dev is plain
// http, so the tests carry it by hand.
const cookieFrom = (res) => /^sid=[\w-]+/.exec(res.headers.get("Set-Cookie"))[0];

async function signup(username, extra = {}) {
  const res = await post("/api/auth/signup", { username, password: "hunter2hunter2", ...extra });
  assert.equal(res.status, 201, `signup ${username}`);
  return { cookie: cookieFrom(res), me: (await res.json()).me };
}

// wrangler dev's local send_email prints each email's headers to its log and writes the
// text to a file, printing its path after "Text: ". Wait for the next email to `to` whose
// subject starts with `subject`, after log position `since` (Robbie's comment
// notifications go to the same address as his login links), and return its text.
async function emailText(to, since, subject = "Log in to") {
  const re = new RegExp(
    `To: ${to.replace(/[.+]/g, "\\$&")}\nSubject: ${subject}[^\n]*\n\nText: (\\S+)\n`,
  );
  for (let i = 0; i < 50; i++) {
    const m = re.exec(log.slice(since));
    if (m) return readFileSync(m[1], "utf8");
    await sleep(100);
  }
  throw new Error(`no "${subject}" email to ${to}`);
}

// Ask for a login link and return the token in it.
async function loginToken(email, path = "/blog/oct-11/") {
  const since = log.length;
  assert.equal((await post("/api/auth/email", { email, path })).status, 204);
  const text = await emailText(email, since);
  assert.ok(text.includes(`rwmt.me${path}#login=`), text);
  return /#login=([\w-]+)/.exec(text)[1];
}

// Robbie's seeded admin account, logged in the only way it can be at first: a login link
// to its email. Read from the database so the address lives only in the migration.
// Returns {cookie, me}, like signup().
async function robbie() {
  const email = db("SELECT email FROM users WHERE admin = 1")[0].email;
  const res = await post("/api/auth/redeem", { token: await loginToken(email) });
  assert.equal(res.status, 200);
  return { cookie: cookieFrom(res), me: (await res.json()).me };
}

// POST /api/comment as `who` ({cookie, me}), or anonymously without it, with `as` set to
// match, the way comments.js sends it.
const addComment = (fields, who) =>
  post("/api/comment", { as: who?.me.username ?? null, ...fields }, who ? as(who.cookie) : {});

test("an anonymous comment is stored as plain text, unverified, and emailed to Robbie", async () => {
  const path = "/blog/plastic-straws/";
  assert.deepEqual(await comments(path), { me: null, comments: [] });

  const res = await addComment({
    path,
    name: "  Ada   Lovelace ",
    body: "  <script>alert(1)</script>\r\n\r\n\r\n\r\nsecond paragraph  ",
  });
  assert.equal(res.status, 201);
  const made = await res.json();
  assert.match(made.created, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.deepEqual(made, {
    id: made.id,
    parent: null,
    name: "Ada Lovelace", // trimmed, inner whitespace collapsed
    body: "<script>alert(1)</script>\n\nsecond paragraph", // as typed: comments.js shows it as text
    html: null, // anonymous comments are never rendered as markdown
    created: made.created,
    edited: null,
    author: false,
    verified: false,
    score: 0,
    deleted: false,
    mine: false,
    vote: 0,
  });

  await addComment({ path, body: "no name given" });
  const listed = (await comments(path)).comments;
  assert.deepEqual(listed[0], made);
  assert.deepEqual(
    listed.map((c) => [c.name, c.body]),
    [
      ["Ada Lovelace", made.body],
      ["Anonymous", "no name given"],
    ],
  );
  assert.ok(!("visitor" in listed[0]), "no visitor hash");
  assert.match(
    db(`SELECT visitor FROM comments WHERE id = ${made.id}`)[0].visitor,
    /^[0-9a-f]{32}$/,
  );

  // The email goes out after the response, so give it a moment to reach wrangler's log.
  const subject = `Subject: New comment on ${path}`;
  for (let i = 0; i < 50 && !log.includes(subject); i++) await sleep(100);
  assert.ok(log.includes(subject), "no notification email");
  assert.ok(!log.includes("comment email failed"));
});

test("anonymous names can't be Robbie's or any account's", async () => {
  const path = "/blog/serial/";
  await signup("Grace_H");
  for (const name of [
    "Robbie",
    "robbie thompson",
    " ROBBIE ",
    "Robbie W. M. Thompson",
    "Ｒｏｂｂｉｅ",
    "grace_h", // an account's name, any case
  ]) {
    assert.equal((await addComment({ path, name, body: "it's me" })).status, 403, name);
  }
  // A leftover `key` field (the old author key) is ignored, not honoured.
  const withKey = await addComment({ path, name: "Robbie", body: "hi", key: "guess" });
  assert.equal(withKey.status, 403);
  assert.deepEqual((await comments(path)).comments, []);
  assert.equal((await addComment({ path, name: "Robbie K", body: "also me" })).status, 201);
});

test("an account's comment is verified, named by its username, and markdown", async () => {
  const path = "/blog/oct-18/";
  const ada = await signup("Ada_L");
  const { cookie, me } = ada;
  assert.deepEqual(me, { id: me.id, username: "Ada_L", admin: false });
  const body =
    "**x** and [a link](https://example.com/) and <script>alert(1)</script> " +
    "and [bad](javascript:alert(1)) and ![i](http://e/x.png)";

  const res = await addComment({ path, name: "Robbie", body }, ada); // name ignored
  assert.equal(res.status, 201);
  const made = await res.json();
  assert.equal(made.name, "Ada_L");
  assert.equal(made.verified, true);
  assert.equal(made.mine, true);
  assert.equal(made.body, body, "the source is kept for editing");
  assert.match(made.html, /<strong>x<\/strong>/);
  assert.match(
    made.html,
    /<a href="https:\/\/example\.com\/" rel="nofollow ugc noopener" target="_blank">a link<\/a>/,
  );
  assert.match(made.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  // The javascript: link stays literal text; the image becomes "!" plus a plain link.
  assert.doesNotMatch(made.html, /<script|href="javascript|<img/);

  const anon = await (await addComment({ path, name: "Anon", body })).json();
  assert.equal(anon.html, null);

  const forOthers = await comments(path);
  assert.equal(forOthers.me, null);
  assert.deepEqual(
    forOthers.comments.map((c) => [c.name, c.verified, c.mine, !!c.html]),
    [
      ["Ada_L", true, false, true],
      ["Anon", false, false, false],
    ],
  );
  const forAda = await comments(path, cookie);
  assert.deepEqual(forAda.me, me);
  assert.deepEqual(forAda.comments[0], made);
});

test("signup, login, logout and the session cookie", async () => {
  const since = log.length;
  const res = await post("/api/auth/signup", {
    username: "Turing",
    password: "enigma-enigma",
    email: " Alan@Example.org ", // stored trimmed and lowercased
    path: "/blog/oct-11/",
  });
  assert.equal(res.status, 201);
  const setCookie = res.headers.get("Set-Cookie");
  assert.match(
    setCookie,
    /^sid=[\w-]{43}; HttpOnly; Secure; SameSite=Lax; Path=\/api\/; Max-Age=31536000$/,
  );
  const cookie = cookieFrom(res);
  const { me, emailPending } = await res.json();
  assert.equal(emailPending, true);
  assert.deepEqual((await comments("/blog/honesty/", cookie)).me, me);
  // Confirm the address, so the account can log in with it below.
  const confirm = await emailText("alan@example.org", since, "Confirm your email");
  const token = /#login=([\w-]+)/.exec(confirm)[1];
  const confirmed = await post("/api/auth/redeem", { token });
  assert.equal(confirmed.status, 200);
  assert.deepEqual(await confirmed.json(), { me });
  // Only the token's hash is stored.
  const sid = cookie.slice("sid=".length);
  assert.equal(db(`SELECT COUNT(*) AS n FROM sessions WHERE token_hash = '${sid}'`)[0].n, 0);
  assert.equal(
    db(`SELECT user_id FROM sessions WHERE token_hash = '${sha256(sid)}'`)[0].user_id,
    me.id,
  );

  const login = (username, password) => post("/api/auth/login", { username, password });
  assert.equal((await login("Turing", "wrong-password")).status, 401);
  assert.equal((await login("nobody-here", "enigma-enigma")).status, 401);
  for (const name of ["Turing", "tUrInG", "ALAN@example.org"]) {
    const ok = await login(name, "enigma-enigma");
    assert.equal(ok.status, 200, name);
    assert.deepEqual(await ok.json(), { me });
  }

  assert.equal((await post("/api/auth/logout", {}, as(cookie))).status, 204);
  assert.equal((await comments("/blog/honesty/", cookie)).me, null);
  assert.equal(
    db(`SELECT COUNT(*) AS n FROM sessions WHERE token_hash = '${sha256(sid)}'`)[0].n,
    0,
  );

  const again = (fields) => post("/api/auth/signup", { password: "long-enough", ...fields });
  const cases = [
    ["duplicate username, other case", 409, { taken: "username" }, { username: "turing" }],
    [
      "a verified account's email",
      409,
      { taken: "email" },
      { username: "Alan2", email: "ALAN@example.org", path: "/blog/oct-11/" },
    ],
    ["email without a path for its link", 400, null, { username: "Alan3", email: "a3@e.org" }],
    ["Robbie", 409, { taken: "username" }, { username: "robbie" }],
    ["a Robbie lookalike", 409, { taken: "username" }, { username: "Robbie_Thompson" }],
    ["the anonymous default", 409, { taken: "username" }, { username: "Anonymous" }],
    ["one letter", 400, null, { username: "a" }],
    ["a space", 400, null, { username: "two words" }],
    ["short password", 400, null, { username: "Shorty", password: "1234567" }],
    ["bad email", 400, null, { username: "Mailer", email: "not an email" }],
  ];
  for (const [name, code, answer, fields] of cases) {
    const r = await again(fields);
    assert.equal(r.status, code, name);
    if (answer) assert.deepEqual(await r.json(), answer, name);
  }
});

test("a login link logs into an existing account, once", async () => {
  const { cookie } = await robbie();
  const { me } = await comments("/blog/honesty/", cookie);
  assert.deepEqual(me, { id: me.id, username: "Robbie", admin: true });

  const email = db("SELECT email FROM users WHERE admin = 1")[0].email;
  const token = await loginToken(email);
  assert.equal((await post("/api/auth/redeem", { token })).status, 200);
  assert.equal((await post("/api/auth/redeem", { token })).status, 400, "spent");

  // Expired: plant a link whose 30 minutes are up.
  db(
    `INSERT INTO login_links (token_hash, email, expires) VALUES ('${sha256("stale-token")}', '${email}', '2000-01-01T00:00:00.000Z')`,
  );
  assert.equal((await post("/api/auth/redeem", { token: "stale-token" })).status, 400);
  assert.equal((await post("/api/auth/redeem", { token: "made-up" })).status, 400);
  assert.equal((await post("/api/auth/redeem", {})).status, 400);

  const ask = (body) => post("/api/auth/email", body);
  assert.equal((await ask({ email: "x@example.org", path: "/dateme/" })).status, 400);
  assert.equal((await ask({ email: "x@example.org", path: "/blog/" })).status, 400);
  assert.equal(
    (await ask({ email: "x@example.org\nBcc: y@e.org", path: "/blog/oct-11/" })).status,
    400,
  );
  assert.equal((await ask({ email: "x@example.org" })).status, 400);
});

test("a login link for a new address makes an account once it has a username", async () => {
  const email = "newbie@example.org";
  const token = await loginToken(email);
  const redeem = (body) => post("/api/auth/redeem", { token, ...body });

  const first = await redeem({});
  assert.equal(first.status, 409);
  assert.deepEqual(await first.json(), { needUsername: true });
  // Neither of these spends the link.
  assert.deepEqual(await (await redeem({ username: "ROBBIE" })).json(), { taken: true });
  assert.equal((await redeem({ username: "x" })).status, 400);

  const made = await redeem({ username: "Newbie" });
  assert.equal(made.status, 200);
  const { me } = await made.json();
  assert.equal(me.username, "Newbie");
  assert.equal((await comments("/blog/honesty/", cookieFrom(made))).me.id, me.id);
  assert.equal((await redeem({ username: "Newbie2" })).status, 400, "spent");

  // The next link to that address logs straight into the account.
  const back = await post("/api/auth/redeem", { token: await loginToken(email) });
  assert.equal(back.status, 200);
  assert.deepEqual(await back.json(), { me });
  assert.equal(db(`SELECT COUNT(*) AS n FROM users WHERE email = '${email}'`)[0].n, 1);
});

test("a login-link account can set a password and then log in with it", async () => {
  const email = "linkonly@example.org";
  const res = await post("/api/auth/redeem", {
    token: await loginToken(email),
    username: "LinkOnly",
  });
  const cookie = cookieFrom(res);
  // No password yet, so there is nothing to log in with.
  assert.equal((await post("/api/auth/login", { username: "LinkOnly", password: "" })).status, 401);

  const set = (password, headers) => post("/api/auth/password", { password }, headers);
  assert.equal((await set("brand-new-pass")).status, 401, "logged out");
  assert.equal((await set("short", as(cookie))).status, 400);
  assert.equal((await set("brand-new-pass", as(cookie))).status, 204);
  assert.match(
    db("SELECT password_hash FROM users WHERE username = 'LinkOnly'")[0].password_hash,
    /^pbkdf2\$100000\$[\w-]{22}\$[\w-]{43}$/,
  );
  const login = await post("/api/auth/login", { username: email, password: "brand-new-pass" });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).me.username, "LinkOnly");
});

test("a signup email counts only once confirmed, and only for the first to confirm it", async () => {
  const email = "contested@example.org";
  const path = "/blog/oct-11/";
  const since = log.length;
  const first = await signup("First_C", { email, path });
  assert.equal(db("SELECT email IS NULL AS none FROM users WHERE username = 'First_C'")[0].none, 1);
  const firstText = await emailText(email, since, "Confirm your email");
  assert.ok(firstText.includes("First_C"), firstText);
  // Pending, so it is no login and no recovery: login by it fails, and a login link to it
  // doesn't reach First_C's account (the address has no account yet).
  const login = { username: email, password: "hunter2hunter2" };
  assert.equal((await post("/api/auth/login", login)).status, 401);
  const link = await post("/api/auth/redeem", { token: await loginToken(email) });
  assert.deepEqual(await link.json(), { needUsername: true });

  // Anyone can type the address at signup; only a confirm link proves it.
  const since2 = log.length;
  const second = await signup("Second_C", { email, path });
  const secondToken = /#login=([\w-]+)/.exec(await emailText(email, since2, "Confirm"))[1];
  const won = await post("/api/auth/redeem", { token: secondToken });
  assert.equal(won.status, 200);
  assert.deepEqual(await won.json(), { me: second.me });
  assert.equal(db("SELECT email FROM users WHERE username = 'Second_C'")[0].email, email);

  const firstToken = /#login=([\w-]+)/.exec(firstText)[1];
  const lost = await post("/api/auth/redeem", { token: firstToken });
  assert.equal(lost.status, 409);
  assert.deepEqual(await lost.json(), { taken: "email" });
  assert.equal(db("SELECT email IS NULL AS none FROM users WHERE username = 'First_C'")[0].none, 1);
  assert.equal(first.me.username, "First_C");
  // And now the address is taken for signups too.
  const third = await post("/api/auth/signup", {
    username: "Third_C",
    password: "hunter2hunter2",
    email,
    path,
  });
  assert.deepEqual(await third.json(), { taken: "email" });
});

test("a comment is refused if the session isn't who the form showed", async () => {
  const path = "/blog/ai-defection/";
  const ada = await signup("Ada_I");
  const bo = await signup("Bo_I");
  const send = (as, headers) => post("/api/comment", { path, body: "hi", as }, headers);
  for (const [name, res] of [
    ["logged in, form was anonymous", await send(null, { Cookie: ada.cookie })],
    ["logged out, form was Ada's", await send("Ada_I")],
    ["logged in as Bo, form was Ada's", await send("Ada_I", { Cookie: bo.cookie })],
    ["username in another case", await send("ada_i", { Cookie: ada.cookie })],
  ]) {
    assert.equal(res.status, 409, name);
    assert.deepEqual(await res.json(), { identity: true }, name);
  }
  assert.equal((await post("/api/comment", { path, body: "hi" })).status, 400, "no as at all");
  assert.equal((await send(7)).status, 400, "as not a string");
  assert.deepEqual((await comments(path)).comments, []);
  assert.equal((await send("Ada_I", { Cookie: ada.cookie })).status, 201);
  assert.equal((await send(null)).status, 201);
});

test("setting a password ends the account's other sessions", async () => {
  const first = await signup("Multi_S", { password: "old-password" });
  const login = await post("/api/auth/login", { username: "Multi_S", password: "old-password" });
  const second = cookieFrom(login);
  const third = cookieFrom(
    await post("/api/auth/login", { username: "Multi_S", password: "old-password" }),
  );
  const other = await signup("Bystander_S");
  assert.equal(
    (await post("/api/auth/password", { password: "new-password" }, as(second))).status,
    204,
  );
  const who = async (cookie) => (await comments("/blog/honesty/", cookie)).me?.username ?? null;
  assert.equal(await who(second), "Multi_S", "the browser that changed it stays logged in");
  assert.equal(await who(first.cookie), null);
  assert.equal(await who(third), null);
  assert.equal(await who(other.cookie), "Bystander_S", "other accounts are untouched");
  assert.equal(db(`SELECT COUNT(*) AS n FROM sessions WHERE user_id = ${first.me.id}`)[0].n, 1);
});

test("a login link that fails to send gives its slot back", async () => {
  // wrangler dev's local send_email never fails, so this calls mailLink directly with a
  // binding that throws and a database that records what it is asked to do.
  const { mailLink } = await import("./api.js");
  const ran = [];
  const env = {
    EMAIL: {
      send: async () => {
        throw new Error("bounced");
      },
    },
    DB: { prepare: (sql) => ({ bind: (...args) => ({ run: async () => ran.push([sql, args]) }) }) },
  };
  const link = { email: "a@example.org", tokenHash: "abc123", href: "https://x/#login=t" };
  const quiet = console.error;
  console.error = () => {}; // mailLink logs the failure
  try {
    await mailLink(env, new URL("https://rwmt.me/"), link, "Log in", ["hi"]);
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(ran, [["DELETE FROM login_links WHERE token_hash = ?", ["abc123"]]]);
});

test("replies hang off a live comment on the same post", async () => {
  const path = "/blog/doom/";
  const top = await (await addComment({ path, name: "Ada", body: "top" })).json();
  const reply = await addComment({ path, name: "Bo", body: "re", parent: top.id });
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).parent, top.id);

  const elsewhere = await (
    await addComment({ path: "/blog/instincts/", name: "Cy", body: "x" })
  ).json();
  const gone = await (await addComment({ path, name: "Di", body: "bye" })).json();
  await post("/api/comment/delete", { id: gone.id }, as((await robbie()).cookie));
  for (const [name, parent] of [
    ["not an integer", "1"],
    ["no such comment", 999999],
    ["another post's comment", elsewhere.id],
    ["a deleted comment", gone.id],
  ]) {
    const res = await addComment({ path, name: "Ed", body: "re", parent });
    assert.equal(res.status, 400, name);
  }
  assert.equal(
    (await comments(path)).comments.filter((c) => c.parent !== null).length,
    1,
    "only the good reply was stored",
  );
});

test("you can edit your own comment and nobody else's", async () => {
  const path = "/blog/enunciation/";
  const ada = await signup("Ada_E");
  const bo = await signup("Bo_E");
  const mine = await (await addComment({ path, body: "frist" }, ada)).json();
  const anon = await (await addComment({ path, name: "Cy", body: "anon" })).json();
  const edit = (id, body, headers) => post("/api/comment/edit", { id, body }, headers);

  const res = await edit(mine.id, "*first*", as(ada.cookie));
  assert.equal(res.status, 200);
  const edited = await res.json();
  assert.equal(edited.body, "*first*");
  assert.match(edited.html, /<em>first<\/em>/);
  assert.match(edited.edited, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.deepEqual((await comments(path, ada.cookie)).comments[0], edited);

  assert.equal((await edit(mine.id, "hijacked", as(bo.cookie))).status, 403);
  assert.equal((await edit(anon.id, "hijacked", as(bo.cookie))).status, 403);
  assert.equal((await edit(mine.id, "hijacked")).status, 401);
  assert.equal((await edit(mine.id, "  ", as(ada.cookie))).status, 400);
  assert.equal((await edit(999999, "x", as(ada.cookie))).status, 404);
  const gone = await (await addComment({ path, body: "oops" }, ada)).json();
  await post("/api/comment/delete", { id: gone.id }, as(ada.cookie));
  assert.equal((await edit(gone.id, "back", as(ada.cookie))).status, 403, "deleted");
  assert.equal((await comments(path)).comments[0].body, "*first*");
});

test("delete is soft: your own, or anyone's as an admin", async () => {
  const path = "/blog/chameleon/";
  const ada = await signup("Ada_D");
  const bo = await signup("Bo_D");
  const del = (id, headers) => post("/api/comment/delete", { id }, headers);
  const mine = await (await addComment({ path, body: "mine" }, ada)).json();
  const reply = await (await addComment({ path, body: "re", parent: mine.id }, bo)).json();
  const anon = await (await addComment({ path, name: "Spam", body: "buy" })).json();

  assert.equal((await del(mine.id)).status, 401, "logged out");
  assert.equal((await del(anon.id)).status, 401, "logged out, anonymous comment");
  assert.equal((await del(mine.id, as(bo.cookie))).status, 403, "someone else's");
  assert.equal((await del(anon.id, as(bo.cookie))).status, 403, "anonymous, not admin");
  assert.equal((await del("1 OR 1=1", as(ada.cookie))).status, 400);
  assert.equal((await del(999999, as(ada.cookie))).status, 404);

  assert.equal((await del(mine.id, as(ada.cookie))).status, 204);
  const admin = (await robbie()).cookie;
  assert.equal((await del(anon.id, as(admin))).status, 204);
  assert.equal((await del(reply.id, as(admin))).status, 204, "an admin deletes an account's too");

  // The rows stay, emptied, so replies keep their place under a [deleted] placeholder.
  const listed = (await comments(path)).comments;
  assert.deepEqual(
    listed.map((c) => [c.id, c.parent, c.name, c.body, c.html, c.deleted]),
    [
      [mine.id, null, "", "", null, true],
      [reply.id, mine.id, "", "", null, true],
      [anon.id, null, "", "", null, true],
    ],
  );
});

test("votes: up, down, change, remove, never your own", async () => {
  const path = "/blog/getting-humbled/";
  const ada = await signup("Ada_V");
  const bo = await signup("Bo_V");
  const cy = await signup("Cy_V");
  const target = await (await addComment({ path, body: "vote" }, ada)).json();
  const vote = async (who, value, id = target.id) => {
    const res = await post("/api/vote", { id, value }, who && as(who.cookie));
    return res.status === 200 ? (await res.json()).score : res.status;
  };

  assert.equal(await vote(bo, 1), 1);
  assert.equal(await vote(bo, 1), 1, "voting twice doesn't count twice");
  assert.equal(await vote(bo, -1), -1, "changed");
  assert.equal(await vote(cy, -1), -2);
  assert.equal((await comments(path, bo.cookie)).comments[0].vote, -1);
  assert.equal(await vote(bo, 0), -1, "removed");
  assert.equal((await comments(path, bo.cookie)).comments[0].vote, 0);
  assert.equal((await comments(path, cy.cookie)).comments[0].vote, -1);
  assert.equal((await comments(path)).comments[0].score, -1);
  assert.equal(db(`SELECT COUNT(*) AS n FROM votes WHERE comment_id = ${target.id}`)[0].n, 1);

  assert.equal(await vote(ada, 1), 403, "own comment");
  assert.equal(await vote(null, 1), 401, "logged out");
  assert.equal(await vote(bo, 2), 400);
  assert.equal(await vote(bo, "1"), 400);
  assert.equal(await vote(bo, 1, 999999), 404);
  assert.equal(db(`SELECT score FROM comments WHERE id = ${target.id}`)[0].score, -1);
});

test("a banned user can log in but not comment, edit or vote", async () => {
  const path = "/blog/magic-rocks/";
  const troll = await signup("Troll_B", { password: "troll-password" });
  const other = await (await addComment({ path, name: "Ada", body: "hi" })).json();
  const own = await (await addComment({ path, body: "mine" }, troll)).json();
  db("UPDATE users SET banned = 1 WHERE username = 'Troll_B'");

  const login = await post("/api/auth/login", { username: "Troll_B", password: "troll-password" });
  assert.equal(login.status, 200);
  const cookie = as(cookieFrom(login));
  assert.equal(
    (await post("/api/comment", { path, body: "again", as: "Troll_B" }, cookie)).status,
    403,
  );
  assert.equal((await post("/api/comment/edit", { id: own.id, body: "x" }, cookie)).status, 403);
  assert.equal((await post("/api/vote", { id: other.id, value: -1 }, cookie)).status, 403);
  assert.equal((await comments(path)).comments.length, 2);
});

test("login attempts from one IP are rate limited", async () => {
  // wrangler dev simulates the rate-limit binding (10 a minute, wrangler.jsonc) locally.
  const ip = { "CF-Connecting-IP": "10.99.0.1" };
  const statuses = [];
  for (let i = 0; i < 12; i++)
    statuses.push((await post("/api/auth/login", { username: "x", password: "y" }, ip)).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses.at(-1), 429);
  // Another IP is unaffected.
  assert.equal((await post("/api/auth/login", { username: "x", password: "y" })).status, 401);
});

test("one address gets at most three open login links", async () => {
  const email = "flooded@example.org";
  const before = log.split(`To: ${email}`).length;
  // The same address however it's typed: the cap counts the normalized form.
  for (const typed of [email, "Flooded@Example.org", ` ${email} `, "FLOODED@example.org", email])
    assert.equal(
      (await post("/api/auth/email", { email: typed, path: "/blog/oct-11/" })).status,
      204,
    );
  await sleep(500);
  assert.equal(log.split(`To: ${email}`).length - before, 3);
});

test("bad comment and auth requests are rejected and write nothing", async () => {
  const path = "/blog/miasma/";
  const ok = { path, as: null, name: "Ada", body: "hello" };
  const login = { username: "x", password: "y" };
  const cases = [
    ["cross-origin", 403, () => post("/api/comment", ok, { Origin: "https://evil.example" })],
    ["curl", 403, () => post("/api/comment", ok, { "User-Agent": "curl/8.7.1" })],
    ["empty", 400, () => addComment({ ...ok, body: " \n " })],
    ["too long", 400, () => addComment({ ...ok, body: "x".repeat(5001) })],
    ["long name", 400, () => addComment({ ...ok, name: "x".repeat(41) })],
    ["huge", 413, () => addComment({ ...ok, body: "x".repeat(40000) })],
    ["name not a string", 400, () => addComment({ ...ok, name: 7 })],
    ["body not a string", 400, () => addComment({ ...ok, body: { a: 1 } })],
    ["not JSON", 400, () => post("/api/comment", "hello")],
    ["not a post", 400, () => addComment({ ...ok, path: "/dateme/" })],
    ["no such post", 400, () => addComment({ ...ok, path: "/blog/no-such-post/" })],
    ["GET to post", 405, () => fetch(base + "/api/comment")],
    ["POST to list", 405, () => post(`/api/comments?path=${path}`, ok)],
    ["list without a path", 400, () => fetch(base + "/api/comments")],
    ["list a non-post", 400, () => fetch(base + "/api/comments?path=/dateme/")],
    ["junk cookie", 401, () => post("/api/vote", { id: 1, value: 1 }, { Cookie: "sid=forged" })],
    [
      "cross-origin login",
      403,
      () => post("/api/auth/login", login, { Origin: "https://evil.example" }),
    ],
    [
      "bot signup",
      403,
      () => post("/api/auth/signup", login, { "User-Agent": "python-requests/2" }),
    ],
    ["huge login", 413, () => post("/api/auth/login", { ...login, password: "x".repeat(3000) })],
    ["GET login", 405, () => fetch(base + "/api/auth/login")],
    ["unknown auth endpoint", 404, () => post("/api/auth/reset", login)],
  ];
  for (const [name, status, send] of cases) assert.equal((await send()).status, status, name);
  assert.equal(
    db(
      "SELECT COUNT(*) AS n FROM comments WHERE path IN ('/blog/miasma/', '/dateme/', '/blog/no-such-post/')",
    )[0].n,
    0,
  );

  // The longest comment allowed does fit, even when every character needs JSON escaping.
  const longest = await addComment({ ...ok, body: '"'.repeat(5000) });
  assert.equal(longest.status, 201);
});

test("Robbie's comments carry the author badge and don't email him", async () => {
  const path = "/blog/on-ease/";
  const res = await addComment({ path, body: "thanks" }, await robbie());
  assert.equal(res.status, 201);
  const made = await res.json();
  assert.deepEqual([made.name, made.author, made.verified], ["Robbie", true, true]);
  await addComment({ path, name: "Ada", body: "reply", parent: made.id });
  await sleep(500);
  assert.equal(
    log.split(`Subject: New comment on ${path}`).length - 1,
    1,
    "Robbie's own comment emailed him",
  );

  // A legacy comment posted with the old author key: verified and badged, but plain text.
  db(
    `INSERT INTO comments (path, name, body, created, author, visitor) VALUES ('${path}', 'Robbie', '**old**', '2026-11-20T00:00:00.000Z', 1, 'x')`,
  );
  const legacy = (await comments(path)).comments.at(-1);
  assert.deepEqual(
    [legacy.name, legacy.author, legacy.verified, legacy.html],
    ["Robbie", true, true, null],
  );
});

test("video Range requests still get 206", async () => {
  const res = await fetch(base + VIDEO, { headers: { Range: "bytes=0-99" } });
  assert.equal(res.status, 206);
  assert.match(res.headers.get("Content-Range"), /^bytes 0-99\/\d+$/);
  assert.equal((await res.arrayBuffer()).byteLength, 100);
});

test("narrations are served from R2, whole or by Range", async () => {
  const size = readFileSync("favicon-32.png").length;
  const whole = await fetch(base + "/listen/a-post.mp3?v=abc");
  assert.deepEqual([whole.status, whole.headers.get("Content-Type")], [200, "audio/mpeg"]);
  assert.equal((await whole.arrayBuffer()).byteLength, size);

  const head = await fetch(base + "/listen/a-post.mp3", { headers: { Range: "bytes=0-99" } });
  assert.equal(head.status, 206);
  assert.equal(head.headers.get("Content-Range"), `bytes 0-99/${size}`);
  assert.equal((await head.arrayBuffer()).byteLength, 100);

  const tail = await fetch(base + "/listen/a-post.mp3", { headers: { Range: "bytes=-50" } });
  assert.equal(tail.headers.get("Content-Range"), `bytes ${size - 50}-${size - 1}/${size}`);
  assert.equal((await tail.arrayBuffer()).byteLength, 50);

  assert.equal((await fetch(base + "/listen/no-such-post.mp3")).status, 404);
});

test("pages are still served as static assets", async () => {
  const res = await fetch(base + "/dateme/");
  assert.equal(res.status, 200);
  const page = await res.text();
  assert.match(page, /<script src="\/hit\.js\?v=[0-9a-f]{8}" defer><\/script>/);
  assert.doesNotMatch(page, /comments/, "standalone pages have no comments");
});

test("a post carries the comments section and its script", async () => {
  const page = await (await fetch(base + "/blog/a-touch-feral/")).text();
  assert.match(page, /<section class="comments" id="comments" hidden>/);
  assert.match(page, /<script src="\/comments\.js\?v=[0-9a-f]{8}" defer><\/script>/);
});

test("the digest sends at 5pm Pacific on either side of daylight saving", async () => {
  const { isSendHour } = await import("./digest.js");
  assert.equal(isSendHour(new Date("2026-12-07T01:00:00Z")), true, "PST: 01:00 UTC");
  assert.equal(isSendHour(new Date("2026-12-07T00:00:00Z")), false);
  assert.equal(isSendHour(new Date("2026-07-07T00:00:00Z")), true, "PDT: 00:00 UTC");
  assert.equal(isSendHour(new Date("2026-07-07T01:00:00Z")), false);
});

test("the digest endpoint needs the key", async () => {
  assert.equal((await fetch(base + "/api/digest", { method: "POST" })).status, 401);
  const wrong = { method: "POST", headers: { Authorization: "Bearer nope" } };
  assert.equal((await fetch(base + "/api/digest", wrong)).status, 401);
  assert.equal((await fetch(base + "/api/digest")).status, 405);
});
