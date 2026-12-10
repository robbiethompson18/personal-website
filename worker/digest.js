// Daily email to Robbie at 5pm Pacific: where his posts got traffic and discussion in the
// last day, so he can go reply. Sent by the Worker's cron (index.js `scheduled`), or on
// demand with `POST /api/digest` and the DIGEST_KEY secret as a bearer token.

const SITE = "https://rwmt.me";
const DOMAINS = ["rwmt.me", "robbiewmthompson.com"];
const DAY = 24 * 60 * 60;
const HN_ME = "robthompson2018"; // Robbie's HN account: his own comments are marked "you"
// HN threads stay worth checking for new comments this long after submission.
const HN_THREAD_DAYS = 14;
// Referrers that aren't someone sharing a post: none, the site itself (and its old domain,
// which only shows up via the redirect), and Kagi (its Small
// Web feed shows every new post, so it sends a burst for each one).
const NOT_SHARES = ["", "internal", "robbiewmthompson.com", "kagi.com"];

// The crons fire at 00:00 and 01:00 UTC (wrangler.jsonc); the one that is 5pm in Pacific
// time sends, so the email keeps its local time across daylight saving.
export function isSendHour(time) {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    hourCycle: "h23",
  }).format(time);
  return hour === "17";
}

export async function digestRequest(request, env) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const key = /^Bearer (.+)$/.exec(request.headers.get("Authorization") || "")?.[1];
  if (!env.DIGEST_KEY || key !== env.DIGEST_KEY) return new Response(null, { status: 401 });
  const text = await sendDigest(env, new Date());
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function sendDigest(env, now) {
  const { subject, text } = await buildDigest(env, now);
  await env.EMAIL.send({ to: env.NOTIFY_EMAIL, from: "digest@rwmt.me", subject, text });
  return text;
}

async function buildDigest(env, now) {
  const since = Math.floor(now / 1000) - DAY;
  // The analytics tables count by UTC day; the one that just ended is the last 24 hours,
  // give or take the hour the cron runs at.
  const day = new Date(now - DAY * 1000).toISOString().slice(0, 10);
  const [site, hn] = await Promise.all([
    siteSection(env, day),
    hnSection(since).catch((err) => [`Hacker News: lookup failed (${err.message})`]),
  ]);
  const searches = DOMAINS.map((d) => `"${d}"`).join(" OR ");
  const lines = [
    ...site.lines,
    "",
    ...hn,
    "",
    "Search for shares the referrers can't name (a t.co visit doesn't say whose tweet):",
    `- X: https://x.com/search?q=${encodeURIComponent(searches)}&f=live`,
    `- Bluesky: https://bsky.app/search?q=${encodeURIComponent(DOMAINS[0])}`,
    // Reddit's search API refuses unauthenticated requests (403), so it's a link too.
    `- Reddit: https://www.reddit.com/search/?q=${encodeURIComponent(DOMAINS.map((d) => `site:${d}`).join(" OR "))}&sort=new`,
  ];
  return { subject: `rwmt.me: ${site.headline}`, text: lines.join("\n") };
}

async function siteSection(env, day) {
  const db = env.DB;
  const notShares = NOT_SHARES.map(() => "?").join(", ");
  const [totals, posts, sources, kagi, comments, reads] = await db.batch([
    db
      .prepare(
        `SELECT (SELECT COALESCE(SUM(count), 0) FROM views WHERE day = ?1) AS views,
                (SELECT COUNT(*) FROM visitors WHERE day = ?1) AS visitors,
                (SELECT COUNT(*) FROM likes WHERE day = ?1) AS likes`,
      )
      .bind(day),
    db
      .prepare(
        `SELECT v.path, v.views, COALESCE(l.likes, 0) AS likes
         FROM (SELECT path, SUM(count) AS views FROM views WHERE day = ? GROUP BY path) v
         LEFT JOIN (SELECT path, COUNT(*) AS likes FROM likes WHERE day = ? GROUP BY path) l
           USING (path)
         WHERE v.path LIKE '/blog/%/' ORDER BY v.views DESC LIMIT 10`,
      )
      .bind(day, day),
    // Each outside referrer that sent a post views that day, and whether it ever had before.
    db
      .prepare(
        `SELECT path, referrer, SUM(count) AS views,
                NOT EXISTS (SELECT 1 FROM views o WHERE o.path = v.path
                            AND o.referrer = v.referrer AND o.day < v.day) AS new
         FROM views v WHERE day = ? AND referrer NOT IN (${notShares})
         GROUP BY path, referrer ORDER BY views DESC`,
      )
      .bind(day, ...NOT_SHARES),
    db
      .prepare(
        "SELECT COALESCE(SUM(count), 0) AS views FROM views WHERE day = ? AND referrer = 'kagi.com'",
      )
      .bind(day),
    db
      .prepare(
        `SELECT path, name, substr(replace(body, char(10), ' '), 1, 160) AS body FROM comments
         WHERE deleted = 0 AND author = 0 AND substr(created, 1, 10) = ? ORDER BY id`,
      )
      .bind(day),
    db.prepare("SELECT path, referrer, seconds, depth FROM reads WHERE day = ?").bind(day),
  ]);
  const readsOf = (keep) => reading(reads.results.filter(keep));
  const t = totals.results[0];
  const fresh = sources.results.filter((s) => s.new).length;
  const lines = [
    `${day} (UTC): ${t.views} views, ${t.visitors} visitors, ${t.likes} likes.`,
    "",
    "Outside sources (NEW = first time this site sent that post anyone):",
    ...(sources.results.length
      ? sources.results.map(
          (s) => `- ${s.new ? "NEW " : ""}${s.referrer} → ${SITE}${s.path}: ${s.views}`,
        )
      : ["- none"]),
    `(Kagi Small Web, not counted above: ${kagi.results[0].views} views` +
      `${readsOf((r) => r.referrer === "kagi.com")})`,
    "",
    "Top posts:",
    ...(posts.results.length
      ? posts.results.map(
          (p) =>
            `- ${p.path}: ${p.views} views, ${p.likes} likes${readsOf((r) => r.path === p.path)}`,
        )
      : ["- none"]),
  ];
  if (comments.results.length) {
    lines.push("", "Comments on the site:");
    for (const c of comments.results)
      lines.push(`- ${c.name} on ${SITE}${c.path}#comments: ${c.body}`);
  }
  const headline =
    `${t.views} views` + (fresh ? `, ${fresh} new source${fresh > 1 ? "s" : ""}` : "");
  return { lines, headline };
}

// A page's reading (reads table, migrations/0004_reads.sql) as a clause for the digest:
// "; 41 reads: median 1m05s, 22% reached the end". Fewer reads than views is normal: a read
// is sent when the tab is hidden, which some closes and crashes never get to.
export function reading(rows) {
  if (!rows.length) return "";
  const seconds = rows.map((r) => r.seconds).sort((a, b) => a - b);
  const mid = seconds.length >> 1;
  const median = Math.round(
    seconds.length % 2 ? seconds[mid] : (seconds[mid - 1] + seconds[mid]) / 2,
  );
  const ended = Math.round((100 * rows.filter((r) => r.depth === 100).length) / rows.length);
  const time =
    median < 60
      ? `${median}s`
      : `${Math.floor(median / 60)}m${String(median % 60).padStart(2, "0")}s`;
  return `; ${rows.length} read${rows.length > 1 ? "s" : ""}: median ${time}, ${ended}% reached the end`;
}

const algolia = async (params) => {
  const res = await fetch(
    `https://hn.algolia.com/api/v1/search_by_date?${new URLSearchParams(params)}`,
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).hits;
};
const hnItem = (id) => `https://news.ycombinator.com/item?id=${id}`;

async function hnSection(since) {
  const threadsSince = since + DAY - HN_THREAD_DAYS * DAY;
  const found = await Promise.all(
    DOMAINS.map((d) =>
      algolia({
        query: d,
        restrictSearchableAttributes: "url",
        tags: "story",
        numericFilters: `created_at_i>${threadsSince}`,
        hitsPerPage: "50",
      }),
    ),
  );
  const stories = found.flat().filter((s) => DOMAINS.some((d) => s.url?.includes(d)));
  const lines = [`Hacker News (submissions from the last ${HN_THREAD_DAYS} days):`];
  if (!stories.length) lines.push("- none");
  for (const s of stories) {
    const isNew = s.created_at_i > since ? "NEW " : "";
    lines.push(
      `- ${isNew}${s.title}: ${s.points} points, ${s.num_comments} comments, by ${s.author}, ${hnItem(s.objectID)}`,
    );
    const replies = await algolia({
      tags: `comment,story_${s.objectID}`,
      numericFilters: `created_at_i>${since}`,
      hitsPerPage: "50",
    });
    for (const c of replies)
      lines.push(
        `    ${c.author === HN_ME ? "you" : c.author}: ${snippet(c.comment_text)} ${hnItem(c.objectID)}`,
      );
  }
  // Comments elsewhere on HN that link a post.
  const mentions = (
    await Promise.all(
      DOMAINS.map((d) =>
        algolia({ query: d, tags: "comment", numericFilters: `created_at_i>${since}` }),
      ),
    )
  )
    .flat()
    .filter((c) => DOMAINS.some((d) => c.comment_text?.includes(d)));
  if (mentions.length) {
    lines.push("Links in other HN threads:");
    for (const c of mentions)
      lines.push(
        `- ${c.author} in "${c.story_title}": ${snippet(c.comment_text)} ${hnItem(c.objectID)}`,
      );
  }
  return lines;
}

// HN comment text is HTML; the email is plain text.
function snippet(html = "") {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, "/")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 200 ? `"${text.slice(0, 200)}…"` : `"${text}"`;
}
