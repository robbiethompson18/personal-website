// Static blog builder: posts/*.md -> blog/<slug>/index.html + blog/index.html + feed.xml
// Run with: npm run build  (or: node build.js)
//
// Each post is a markdown file with a tiny frontmatter block:
//   ---
//   title: How to Make People Feel Smart
//   date: 2025-01-25
//   ---
//   <markdown body, with [^1] style footnotes>

import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  rmdirSync,
  copyFileSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import katex from "@vscode/markdown-it-katex";
import { imageSize } from "image-size";
import cite from "./cite.js";
import claudeFence from "./claude-fence.js";
import { SITE, LEGACY_URL, liveAssetUrl } from "./site.js";

// Set by `npm run dev`/`watch` so post pages link back to the drafts index
// locally, where you actually want to land on the thing you're editing.
const DEV = !!process.env.DEV;

// A DEV build writes to .dev/ (gitignored), never to the committed blog/ and
// feed.xml. It has to: DEV rewrites every post's back-link to /blog/drafts/, and
// the watcher rebuilds ALL posts on any change under posts/, so a dev session left
// running would otherwise scribble drafts-links across the tracked build output and
// the next `git add blog/` would ship them site-wide. That happened three times.
// `npm run dev` serves .dev/ as its docroot; linkDevRoot() fills it in.
const OUT = DEV ? ".dev" : ".";

const md = new MarkdownIt({ html: true, linkify: true, typographer: true })
  .use(footnote)
  .use(katex.default ?? katex)
  .use(cite)
  .use(claudeFence); // ```claude boxes: see claude-fence.js

// Only autolink explicit URLs (https://...), not bare domains — otherwise
// filenames like skill.md linkify (.md is Moldova's TLD).
md.linkify.set({ fuzzyLink: false });

// Links to other sites open in a new tab, so a reader checking a source doesn't lose
// their place in the post. Same-site and in-page links (#fn1, #src-x) stay in the tab.
const NEW_TAB = ' target="_blank" rel="noopener"';
// Old posts link to the legacy domain absolutely; those are still this site.
const SITE_HOSTS = new Set([SITE.url, LEGACY_URL].map((u) => new URL(u).hostname));
const isSameSite = (href) => SITE_HOSTS.has(new URL(href).hostname.replace(/^www\./, ""));
md.renderer.rules.link_open = (tokens, idx, options, env, slf) => {
  const href = tokens[idx].attrGet("href") ?? "";
  if (/^https?:\/\//.test(href) && !isSameSite(href)) {
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noopener");
  }
  return slf.renderToken(tokens, idx, options);
};

// Title the footnote section "Notes" (the commentary/aside stream), to sit
// alongside the "Sources" section cite.js appends. Mirrors the default
// markdown-it-footnote block markup, plus the heading.
md.renderer.rules.footnote_block_open = () =>
  '<hr class="footnotes-sep">\n<section class="footnotes">\n' +
  '<h2 class="footnotes-title" id="notes">Notes <a class="heading-anchor" href="#notes" aria-label="Link to this section">#</a></h2>\n<ol class="footnotes-list">\n';

// Give every markdown heading a stable id + a hover-visible "#" anchor, so
// sections are linkable (like Substack). The slug is derived from the heading
// text; duplicate slugs get -2, -3, … suffixes so ids stay unique per page.
function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "") // drop punctuation
    .trim()
    .replace(/\s+/g, "-");
}
md.core.ruler.push("heading_anchors", (state) => {
  const seen = new Map();
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "heading_open") continue;
    const inline = tokens[i + 1]; // heading_open, inline, heading_close
    let slug = slugify(inline.content);
    if (!slug) continue;
    const n = (seen.get(slug) ?? 0) + 1;
    seen.set(slug, n);
    if (n > 1) slug = `${slug}-${n}`;
    tokens[i].attrSet("id", slug);
    // Append a "#" link as the last child of the heading's inline content.
    const link = new state.Token("html_inline", "", 0);
    link.content = ` <a class="heading-anchor" href="#${slug}" aria-label="Link to this section">#</a>`;
    inline.children.push(link);
  }
});

// Show a reused footnote as [1] [1] instead of [1] [1:1]. Only the visible
// caption changes; the anchor IDs (fnref1 vs fnref1:1) stay unique, so each
// citation's back-link still returns to the right spot.
md.renderer.rules.footnote_caption = (tokens, idx) => `[${tokens[idx].meta.id + 1}]`;

// A reused footnote otherwise gets one bare ↩︎ per citation (↩︎ ↩︎), which are
// indistinguishable. Emit a single back-arrow that returns to the first citation.
md.renderer.rules.footnote_anchor = (tokens, idx, options, env, slf) => {
  if (tokens[idx].meta.subId > 0) return "";
  const id = slf.rules.footnote_anchor_name(tokens, idx, options, env, slf);
  return ` <a href="#fnref${id}" class="footnote-backref">↩︎</a>`;
};

// Glue every footnote marker to the word before it: strip any space in
// "land. [5]" so the superscript hugs the word directly and can never wrap to
// the next line on its own. Token-level (not a regex on source) so it only ever
// touches real footnote refs, never a "[^...]" inside code or prose.
md.core.ruler.after("inline", "footnote_nbsp", (state) => {
  for (const blk of state.tokens) {
    if (blk.type !== "inline") continue;
    const kids = blk.children;
    for (let i = 1; i < kids.length; i++) {
      if (kids[i].type !== "footnote_ref") continue;
      const prev = kids[i - 1];
      if (prev.type === "text") prev.content = prev.content.replace(/\s+$/, "");
    }
  }
});

// Stripping spaces isn't enough: UAX #14 allows a line break between "." and
// "[", so "scores.[4]" can still wrap. A WORD JOINER (U+2060) before the
// marker forbids the break.
const footnoteRefRenderer = md.renderer.rules.footnote_ref;
md.renderer.rules.footnote_ref = (...args) => "⁠" + footnoteRefRenderer(...args);

// `![alt](clip.mp4)` is a video, not an image: the same one line of markdown, and
// the clip sits beside FINAL_POST.md like any other asset. A sibling clip.jpg, if
// there is one, becomes the poster; without it iOS Safari shows an empty box
// until you press play.
const imageRenderer = md.renderer.rules.image;
md.renderer.rules.image = (tokens, idx, options, env, slf) => {
  const src = tokens[idx].attrGet("src");
  if (!src.endsWith(".mp4")) return imageRenderer(tokens, idx, options, env, slf);
  const poster = src.replace(/\.mp4$/, ".jpg");
  const hasPoster = env.assetDir && existsSync(join(env.assetDir, poster));
  // The markdown title slot sets the display height: ![alt](clip.mp4 "400px").
  const height = tokens[idx].attrGet("title");
  return `<video src="${esc(src)}"${hasPoster ? ` poster="${esc(poster)}"` : ""}${height ? ` style="max-height: ${esc(height)}"` : ""} aria-label="${esc(tokens[idx].content)}" controls playsinline preload="metadata"></video>`;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// --- helpers -------------------------------------------------------------

// Parse a YYYY-MM-DD date string into display + RFC-822 forms without relying
// on the local timezone (date-only strings would otherwise shift a day).
function fmtDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
function rfc822(iso) {
  // Anchor at noon UTC so the weekday/day are stable regardless of TZ.
  return new Date(`${iso}T12:00:00Z`).toUTCString();
}
function esc(s = "") {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Minimal frontmatter parser: a leading ---\n...\n--- block of key: value lines.
function parse(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i === -1) continue;
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: m[2] };
}

// --- templates -----------------------------------------------------------

// Content-hash the shared asset URLs so a CSS/JS edit shows up on the next page
// load instead of after the browser's (or GitHub Pages') cache expires. Without
// this, the dev server's cache-less responses let Chrome keep an old blog.css
// for the rest of the session, which looks exactly like a broken stylesheet.
function versioned(file) {
  const hash = createHash("md5").update(readFileSync(file)).digest("hex").slice(0, 8);
  return `/${file}?v=${hash}`;
}
const BLOG_CSS = versioned("blog.css");
const FOOTNOTES_JS = versioned("footnotes.js");
const HIT_JS = versioned("hit.js"); // page-view counter + like button; see worker/CLAUDE.md
const COMMENTS_JS = versioned("comments.js"); // posts only; see worker/CLAUDE.md

// DEV only: poll this page's Last-Modified and reload when the watcher rebuilds it. Every
// posts/ change (prose or a re-rendered chart) rewrites every page, so this catches both.
const DEV_RELOAD = `
    <script>
      let seen;
      setInterval(async () => {
        const res = await fetch(location.pathname, { method: "HEAD", cache: "no-store" }).catch(() => null);
        const stamp = res?.headers.get("last-modified");
        if (seen && stamp && stamp !== seen) location.reload();
        seen = stamp ?? seen;
      }, 1000);
    </script>`;

function layout({ title, canonical, body, hasMath, hasComments = false }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${SITE.url}/assets/og-image.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="alternate" type="application/rss+xml" title="${esc(SITE.title)}" href="/feed.xml" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <link rel="icon" type="image/png" href="/favicon-32.png" sizes="32x32" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="stylesheet" href="${BLOG_CSS}" />${hasMath ? '\n    <link rel="stylesheet" href="/vendor/katex/katex.min.css" />' : ""}
  </head>
  <body>
${body}
    <script src="${FOOTNOTES_JS}" defer></script>
    <script src="${HIT_JS}" defer></script>${hasComments ? `\n    <script src="${COMMENTS_JS}" defer></script>` : ""}${DEV ? DEV_RELOAD : ""}
  </body>
</html>
`;
}

// GitHub mark (octicon "mark-github", MIT). Optional `repo:` frontmatter renders
// a code link inline with the dates; the label is the last path segment.
const GITHUB_MARK = `<svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>`;
function repoLink(url) {
  if (!url) return "";
  const label = url.replace(/\/$/, "").split("/").pop();
  return `<span class="post-repo"><a href="${esc(url)}"${NEW_TAB}>${GITHUB_MARK}${esc(label)}</a></span>`;
}

// Like buttons on every post (not standalone pages): a bare heart beside the title, and
// a labelled one ("Like ♡ 1234") centred at the end of the text, above Notes and Sources. hit.js fills
// both on click and remembers it in localStorage; the like is a private signal to
// Robbie, so the real count is never shown (hit.js shows a gag one). Heart: Material Icons "favorite" (Apache 2.0).
const HEART = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
const likeButton = (label = "") =>
  `<button class="like" type="button" aria-label="Like this post" aria-pressed="false">${label}${HEART}</button>`;
const LIKE_ROW = `<p class="like-row">${likeButton("<span>Like</span>")}</p>\n`;

// Listen buttons under the dates of every post listen.js has narrated (listen/manifest.json),
// one per voice. Clicking one swaps the buttons for the browser's own player playing that voice;
// nothing loads before.
const LISTEN = JSON.parse(readFileSync("listen/manifest.json", "utf8"));
// openai is listen.js's fallback voice: only on posts with no Daniel narration.
const VOICE_LABELS = { robbie: "Robbie's AI voice", daniel: "British narrator", openai: "British narrator" }; // keys of VOICES in listen.js
function listenButton(slug) {
  const buttons = Object.entries(VOICE_LABELS)
    .filter(([voice]) => LISTEN[slug]?.[voice] && !(voice === "openai" && LISTEN[slug].daniel))
    .map(([voice, label]) => {
      const audio = LISTEN[slug][voice];
      const minutes = Math.max(1, Math.round(audio.seconds / 60));
      // ?v= because a re-narrated post keeps its URL.
      const src = `/listen/${voice}/${slug}.mp3?v=${audio.hash.slice(0, 8)}`;
      return `<button type="button" data-src="${src}" onclick="const p = this.parentNode, a = p.querySelector('audio'); a.src = this.dataset.src; a.hidden = false; a.play(); p.querySelectorAll('button').forEach((b) => b.remove())">&#9654;&#xFE0E; ${label} · ${minutes} min</button>`;
    });
  if (!buttons.length) return "";
  return `\n          <p class="listen">${buttons.join("")}<audio preload="none" controls hidden></audio></p>`;
}

// Robbie's self-rating (`rating:` frontmatter, default 3) as five stars: on each index
// row and beside the like heart on the post itself.
const stars = (rating) =>
  `<span class="post-stars" title="${rating}/5">${"★".repeat(rating)}${"☆".repeat(5 - rating)}</span>`;

// The end of the text is where the Notes (footnotes) or Sources section starts, or the
// end of the html when a post has neither.
function withLikeRow(html) {
  const tail = html.search(/<hr class="(footnotes|sources)-sep">/);
  return tail === -1 ? html + LIKE_ROW : html.slice(0, tail) + LIKE_ROW + html.slice(tail);
}

// Comments on every post (not standalone pages), below Notes and Sources. Only empty,
// hidden containers here: comments.js builds the account bar, the forms (whose maxlengths
// match the caps worker/api.js enforces) and the reply tree from the Worker, then unhides
// the section. The forms depend on whether the reader is logged in, which only the Worker
// knows, so they can't be rendered at build time. No count is shown.
const COMMENTS = `
      <section class="comments" id="comments" hidden>
        <h2>Comments</h2>
        <div class="comment-account"></div>
        <div class="comment-compose"></div>
        <div class="comment-sort" hidden></div>
        <ol class="comment-list"></ol>
      </section>`;

// `standalone` is a page from pages/<slug>/, served at /<slug>/: the same template
// without the blog chrome (banner, back-link, "more writing" footer).
function postPage(p, { standalone = false } = {}) {
  const draftBanner = p.draft
    ? `<p class="draft-banner">Draft — not in the index or feed</p>\n          `
    : p.archive
      ? `<p class="draft-banner">Archived — not in the index or feed</p>\n          `
      : "";
  const blogHref = DEV ? "/blog/drafts/" : p.project ? "/projects/" : "/blog/";
  const backLink = standalone
    ? ""
    : `${draftBanner}<p class="post-meta"><a href="${blogHref}">&larr; ${p.project ? "Projects" : "Blog"}</a></p>\n          `;
  const dates = standalone
    ? ""
    : `\n          <p class="post-dates"><span>Published <time datetime="${p.meta.date}">${fmtDate(p.meta.date)}</time></span><span>Last edited <time datetime="${p.updated}">${fmtDate(p.updated)}</time></span>${repoLink(p.meta.repo)}</p>${listenButton(p.slug)}`;
  const footer = standalone
    ? ""
    : `\n      <footer class="post-footer">\n        <p><a href="${blogHref}">&larr; More ${p.project ? "projects" : "writing"}</a></p>\n      </footer>`;
  const h1 = `<h1>${esc(p.meta.title)}</h1>`;
  const title = standalone
    ? h1
    : `<div class="title-row">${h1}${likeButton()}${stars(p.rating)}</div>`;
  const body = `    <main class="post">
      <article>
        <header class="post-header">
          ${backLink}${title}${dates}
        </header>
        ${standalone ? p.html : withLikeRow(p.html)}
      </article>${standalone ? "" : COMMENTS}${footer}
    </main>`;
  return layout({
    title: p.meta.title,
    canonical: `${SITE.url}/${standalone ? "" : "blog/"}${p.slug}/`,
    body,
    hasMath: p.hasMath,
    hasComments: !standalone,
  });
}

// `path` is the index's URL path under the site root (e.g. "blog/", "projects/").
// `showProjectTag` marks project entries on mixed indexes (drafts, archive); the
// blog and projects indexes are already split, so they don't need it.
function indexPage(posts, { heading, path, showProjectTag = false }) {
  // Rating-desc is the default order; posts arrive date-sorted, so the stable
  // sort keeps newest-first within each rating tier.
  const items = [...posts]
    .sort((a, b) => b.rating - a.rating)
    .map((p) => {
      const tags =
        (p.draft ? ' <span class="draft-tag">draft</span>' : "") +
        (p.archive ? ' <span class="draft-tag archive-tag">archive</span>' : "") +
        (showProjectTag && p.project ? ' <span class="draft-tag project-tag">project</span>' : "");
      // An `external:` post links out; its optional `logo:` sits faded beside the row.
      const ext = p.meta.external;
      const href = ext ? esc(ext) : `/blog/${p.slug}/`;
      const logo = p.meta.logo
        ? `<span class="post-logo" style="--logo: url('${esc(p.meta.logo)}')" title="${esc(new URL(ext).hostname.replace(/^www\./, ""))}"></span>`
        : "";
      return `        <li data-rating="${p.rating}"${ext ? ' class="external"' : ""}>
          ${logo}<a class="post-link" href="${href}"${ext ? NEW_TAB : ""}>${esc(p.meta.title)}${tags}</a>
          <span class="post-date"><time datetime="${p.meta.date}">${fmtDate(p.meta.date)}</time>${stars(p.rating)}</span>
        </li>`;
    })
    .join("\n");
  const body = `    <main class="index">
      <header class="index-header">
        <h1>${esc(heading)}</h1>
        <p class="index-sub"><a class="sort-toggle" href="#">sort by date</a> · <a href="/">rwmt.me</a> · <a href="/feed.xml">RSS</a></p>
      </header>
      <ul class="post-list">
${items}
      </ul>
    </main>
    <script>
      // Client-side only; preference persists in localStorage.
      const sortList = document.querySelector(".post-list");
      const sortByRating = [...sortList.children];
      const sortByDate = [...sortByRating].sort((a, b) =>
        b.querySelector("time").dateTime.localeCompare(a.querySelector("time").dateTime),
      );
      const sortToggle = document.querySelector("a.sort-toggle");
      let sortedByRating = true;
      const applySort = () => {
        for (const li of sortedByRating ? sortByRating : sortByDate) sortList.appendChild(li);
        sortToggle.textContent = sortedByRating ? "sort by date" : "sort by rating";
      };
      try {
        if (localStorage.getItem("blogSort") === "date") sortedByRating = false;
      } catch {}
      applySort();
      sortToggle.addEventListener("click", (e) => {
        e.preventDefault();
        sortedByRating = !sortedByRating;
        try {
          localStorage.setItem("blogSort", sortedByRating ? "rating" : "date");
        } catch {}
        applySort();
      });
    </script>`;
  return layout({
    title: "Robbie Thompson's Website", // every index page; link previews show it with no line under it
    canonical: `${SITE.url}/${path}`,
    body,
  });
}

// The feed's <content:encoded> is consumed out of context — RSS readers, email,
// and cross-post importers (e.g. Substack) have no base URL, so a relative image
// src like "charts/foo.png" resolves to nothing, and an in-page anchor like
// href="#fn1" (footnotes, heading "#" links, backrefs) goes nowhere. Absolute-ize
// both against the post's live URL. Image URLs go through liveAssetUrl (site.js),
// which prefers the light-theme chart variant for these light-background surfaces.
function feedHtml(p) {
  return p.html
    .replace(
      /\b(src|poster)="(?!https?:|\/)([^"]+)"/g,
      (_m, attr, rel) => `${attr}="${liveAssetUrl(p.slug, rel)}"`,
    )
    .replace(/\bhref="#/g, `href="${SITE.url}/blog/${p.slug}/#`);
}

// GUIDs stay on the legacy domain forever (site.js LEGACY_URL): readers dedupe on the GUID
// text, so changing it would re-show the whole archive as new. isPermaLink="false" because
// it is no longer the live URL; <link> is.
function feed(posts) {
  const items = posts
    .map(
      (p) => `    <item>
      <title>${esc(p.meta.title)}</title>
      <link>${SITE.url}/blog/${p.slug}/</link>
      <guid isPermaLink="false">${LEGACY_URL}/blog/${p.slug}/</guid>
      <pubDate>${rfc822(p.meta.date)}</pubDate>
      <description></description>
      <content:encoded><![CDATA[${feedHtml(p).replace(/\]\]>/g, "]]]]><![CDATA[>")}]]></content:encoded>
    </item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(SITE.title)}</title>
    <link>${SITE.url}/blog/</link>
    <atom:link href="${SITE.url}/feed.xml" rel="self" type="application/rss+xml" />
    <description>${esc(SITE.description)}</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
}

// --- build ---------------------------------------------------------------

// Recursively copy a post folder's assets (anything that isn't markdown) into
// its output dir, e.g. posts/<slug>/charts/foo.png -> blog/<slug>/charts/foo.png.
// Chart .py sources are published on purpose (the chart-source captions link to
// them); interpreter/editor junk like __pycache__ and dotfiles is not.
function copyAssets(srcDir, destDir) {
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    if (e.name === "__pycache__" || e.name.startsWith(".")) continue;
    const src = join(srcDir, e.name);
    const dest = join(destDir, e.name);
    if (e.isDirectory()) {
      mkdirSync(dest, { recursive: true });
      copyAssets(src, dest);
      if (readdirSync(dest).length === 0) rmdirSync(dest); // e.g. an excerpts/ folder of only .md
    } else if (!e.name.endsWith(".md")) {
      copyFileSync(src, dest);
    }
  }
}

// markdown-it renders broken footnotes and unclosed math as *literal text*
// without ever throwing, so a typo'd `[^foo]` or a stray `$` would otherwise
// sail through as a "successful" build with mangled output. These checks catch
// the common silent degradations and surface them as build warnings. (Named
// "check", not "lint", to avoid colliding with lint.sh — the Prettier formatter.)
function checkContent(body) {
  const issues = [];

  // Strip the zones where `$` and `[^...]` are legitimately literal, so we don't
  // false-alarm on code samples, editor notes, etc.
  const prose = body
    .replace(/^(`{3,})[ \t]*claude\b.*\n([\s\S]*?)^\1`*[ \t]*$/gm, "$2") // ```claude boxes are prose: keep their text, drop the fence lines
    .replace(/^(`{3,})[\s\S]*?^\1`*[ \t]*$/gm, "") // fenced code blocks (````-fences may contain ```)
    .replace(/`[^`]*`/g, "") // inline code spans
    .replace(/<!--[\s\S]*?-->/g, ""); // HTML comments (@claude/@robbie notes)

  // Footnotes: every `[^id]` reference needs a matching `[^id]:` definition, and
  // an unreferenced definition is silently dropped from the output entirely.
  const defs = new Set();
  const refs = new Set();
  for (const m of prose.matchAll(/^[ \t]*\[\^([^\]]+)\]:/gm)) defs.add(m[1]);
  for (const m of prose.matchAll(/\[\^([^\]]+)\](?!:)/g)) refs.add(m[1]);
  for (const id of refs)
    if (!defs.has(id))
      issues.push(`footnote [^${id}] is referenced but never defined (renders as literal text)`);
  for (const id of defs)
    if (!refs.has(id))
      issues.push(`footnote [^${id}] is defined but never referenced (silently dropped)`);

  // Source citations (cite.js): every `[phrase](@id)` reference needs a matching
  // `{@id}:` definition, and an unreferenced definition renders nothing.
  const citeDefs = new Set();
  const citeRefs = new Set();
  for (const m of prose.matchAll(/^[ \t]*\{@([\w-]+)\}:/gm)) citeDefs.add(m[1]);
  for (const m of prose.matchAll(/\]\(@([\w-]+)\)/g)) citeRefs.add(m[1]);
  for (const id of citeRefs)
    if (!citeDefs.has(id))
      issues.push(`source (@${id}) is cited but never defined ({@${id}}: … is missing)`);
  for (const id of citeDefs)
    if (!citeRefs.has(id))
      issues.push(`source {@${id}} is defined but never cited (renders nothing)`);

  // Math: with the dollar-sign delimiter, currency `$` is escaped as `\$`. Once
  // those are removed, every remaining `$` should pair up into a `$…$` / `$$…$$`
  // span — an odd count means an unclosed span or a currency `$` missing its `\`.
  const dollars = prose.replace(/\\\$/g, "").match(/\$/g)?.length ?? 0;
  if (dollars % 2 !== 0)
    issues.push(
      `odd number of unescaped '$' (${dollars}) — an unclosed $…$ math span, or a currency $ that needs escaping as \\$`,
    );

  return issues;
}

// `<!-- include excerpts/foo.md -->` on its own line splices that file (path
// relative to the post folder) into the body before rendering, so a long
// verbatim excerpt can live outside FINAL_POST.md. Included files keep the .md
// extension so the builder neither renders them as posts nor copies them to
// blog/. Expanded after checkContent on purpose: the footnote/cite/math checks
// are for Robbie's prose, not for stray `$`s in someone else's benchmark.
function expandIncludes(body, dir) {
  return body.replace(/^<!--\s*include\s+(\S+)\s*-->$/gm, (_m, rel) =>
    readFileSync(join(dir, rel), "utf8").trimEnd(),
  );
}

// blog.css sizes a .photo-row so its photos share one height and fit on one line.
// CSS can't see a photo's shape, so stamp each row child (the <figure>, or a bare
// <img>) with its width/height ratio as --ar.
function stampPhotoRatios(html, assetDir) {
  return html.replace(/<div class="photo-row"[\s\S]*?<\/div>/g, (row) =>
    row.replace(/(<figure>)?<img ([^>]*?)src="([^"]+)"/g, (_m, figure, attrs, src) => {
      const { width, height, orientation } = imageSize(readFileSync(join(assetDir, src)));
      const sideways = orientation >= 5; // EXIF says the browser will show it rotated 90°
      const style = ` style="--ar: ${(sideways ? height / width : width / height).toFixed(3)}"`;
      return figure
        ? `<figure${style}><img ${attrs}src="${src}"`
        : `<img${style} ${attrs}src="${src}"`;
    }),
  );
}

// Every post is a folder: posts/<slug>/FINAL_POST.md is the published body,
// with co-located assets (charts/, images) copied to the output. Other .md
// files in the folder (POST_DRAFT.md, POST_RESEARCH.md) are ignored by the build.
function loadPost(slug, mdPath, assetDir) {
  const { meta, body } = parse(readFileSync(mdPath, "utf8"));
  if (!meta.title || !meta.date) throw new Error(`${mdPath}: frontmatter needs title and date`);
  const html = stampPhotoRatios(
    md.render(expandIncludes(body, assetDir), { assetDir }), // assetDir: the video poster lookup
    assetDir,
  );
  // KaTeX always emits <span class="katex">; use that to pull in its stylesheet
  // only on pages that actually render math (same lazy-load spirit as charts).
  const hasMath = html.includes('class="katex"');
  // "Last edited" is an editorial statement, not a file-touch: it mirrors the
  // published date until you opt in with an `updated: YYYY-MM-DD` frontmatter field.
  const updated = meta.updated || meta.date;
  return {
    slug,
    meta,
    html,
    updated,
    draft: meta.draft === "true",
    archive: meta.archive === "true",
    // A post is either a blog post or a project; projects list at /projects/
    // instead of /blog/ but keep their /blog/<slug>/ URL.
    project: meta.project === "true",
    rating: Math.min(5, Math.max(1, Number(meta.rating) || 3)),
    hasMath,
    assetDir,
    issues: checkContent(body),
  };
}

const posts = [];
for (const e of readdirSync("posts", { withFileTypes: true })) {
  if (!e.isDirectory()) continue;
  const mdPath = join("posts", e.name, "FINAL_POST.md");
  if (existsSync(mdPath)) posts.push(loadPost(e.name, mdPath, join("posts", e.name)));
}
posts.sort((a, b) => b.meta.date.localeCompare(a.meta.date));

for (const p of posts) {
  if (p.meta.external) continue; // lives on another site; only the index links to it
  const dir = join(OUT, "blog", p.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), postPage(p));
  if (p.assetDir) copyAssets(p.assetDir, dir);
}

// `redirect_from: old-slug, older-slug` keeps a renamed post's old URLs alive.
// GitHub Pages has no server-side redirects, so each old slug gets a stub page
// that forwards to the new URL and names it as canonical for search engines.
for (const p of posts) {
  const to = `/blog/${p.slug}/`;
  for (const old of (p.meta.redirect_from || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    mkdirSync(join(OUT, "blog", old), { recursive: true });
    writeFileSync(
      join(OUT, "blog", old, "index.html"),
      `<!doctype html>\n<meta charset="UTF-8" />\n<title>${esc(p.meta.title)}</title>\n<link rel="canonical" href="${SITE.url}${to}" />\n<meta http-equiv="refresh" content="0; url=${to}" />\n<a href="${to}">This post has moved.</a>\n`,
    );
  }
}

// Standalone pages: pages/<slug>/index.md renders to /<slug>/ at the site root,
// through the same pipeline and template as a post but without the blog chrome.
// They are not posts, so no index or feed lists them.
const pages = [];
for (const e of readdirSync("pages", { withFileTypes: true })) {
  if (!e.isDirectory()) continue;
  const src = join("pages", e.name);
  const page = loadPost(e.name, join(src, "index.md"), src);
  const dir = join(OUT, e.name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), postPage(page, { standalone: true }));
  copyAssets(src, dir);
  pages.push(page);
}

// Drafts and archived posts render at their own URL but stay out of the public
// indexes and the feed. Published posts split into /blog/ and /projects/; the
// feed carries both.
const published = posts.filter((p) => !p.draft && !p.archive);
function writeIndex(dir, posts, opts) {
  mkdirSync(join(OUT, dir), { recursive: true });
  writeFileSync(join(OUT, dir, "index.html"), indexPage(posts, { path: `${dir}/`, ...opts }));
}
writeIndex(
  "blog",
  published.filter((p) => !p.project),
  { heading: "Blog" },
);
writeIndex(
  "projects",
  published.filter((p) => p.project),
  { heading: "Projects" },
);
writeFileSync(join(OUT, "feed.xml"), feed(published.filter((p) => !p.meta.external)));

// Two private-ish indexes, unlinked from anywhere and kept out of feed.xml:
//   /blog/drafts/  — every post (drafts + archive + projects included), for eyeballing.
//   /blog/archive/ — just the archived (retired) posts.
writeIndex("blog/drafts", posts, { heading: "Blog (incl. drafts)", showProjectTag: true });
writeIndex(
  "blog/archive",
  posts.filter((p) => p.archive),
  { heading: "Archive", showProjectTag: true },
);

// .dev/ holds only the generated blog/ and feed.xml, so symlink the rest of the
// site (blog.css, assets/, vendor/, favicons, the root index.html, ...) next to
// them. Then `http.server --directory .dev` serves a complete site and nothing in
// the tracked tree is written. Regenerated every build so new root assets appear.
if (DEV) {
  const generated = new Set(["blog", "projects", "feed.xml"]);
  for (const e of readdirSync(".", { withFileTypes: true })) {
    if (e.name.startsWith(".") || generated.has(e.name) || e.name === "node_modules") continue;
    const link = join(OUT, e.name);
    if (!existsSync(link)) symlinkSync(join("..", e.name), link);
  }
}

const excluded = posts.length - published.length;
console.log(
  `Built ${posts.length} post(s) -> ${OUT === "." ? "" : OUT + "/"}blog/, feed.xml` +
    (excluded ? ` (${excluded} draft/archived excluded from index/feed)` : ""),
);

// Content warnings are non-fatal: the HTML is already written (so previews still
// work), but we flag the silent degradations and exit non-zero so `npm run build`
// in CI / a `&&` chain — and the watch terminal — visibly fail.
const warnings = [...posts, ...pages].flatMap((p) => p.issues.map((i) => `  ⚠️  ${p.slug}: ${i}`));
if (warnings.length) {
  console.error(`\n${warnings.length} content warning(s):\n${warnings.join("\n")}`);
  process.exitCode = 1;
}
