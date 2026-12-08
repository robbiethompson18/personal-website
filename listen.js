// Narration audio for posts: reads a post aloud with ElevenLabs, saves listen/<slug>.mp3 and
// uploads it to the R2 bucket the Worker serves /listen/ from (the mp3s are too big for git;
// the local copy is gitignored and is what the dev server plays).
// build.js puts a Listen button on every post that has an entry in listen/manifest.json.
// Not part of the build: run it by hand, it costs money per character.
//
//   npm run listen                    how long each published post is, and which are stale
//   npm run listen -- <slug> [...]    (re)generate these posts
//   npm run listen -- --all           generate every published post that is missing or stale
//   npm run listen -- --text <slug>   print the text that would be read, without generating
//
// `npm run listen` loads ELEVENLABS_API_KEY from .env (gitignored). "Stale" means the post's spoken text, the voice
// or the model changed since its audio was made.

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import katex from "@vscode/markdown-it-katex";
import cite from "./cite.js";
import claudeFence from "./claude-fence.js";

const VOICE = "onwK4e9ZLuTAKqWW03F9"; // "Daniel", a stock ElevenLabs voice. Swap for Robbie's own once it's cloned.
const MODEL = "eleven_v4_turbo"; // half the credits of eleven_v4, ElevenLabs' top pick for narration
const KBPS = 64;
const MANIFEST = "listen/manifest.json";
const BUCKET = "personal-website-listen"; // binding LISTEN in wrangler.jsonc

// The same parser build.js renders with, so the audio follows the page's block structure.
const md = new MarkdownIt({ html: true, linkify: true, typographer: true })
  .use(footnote)
  .use(katex.default ?? katex)
  .use(cite)
  .use(claudeFence);
md.linkify.set({ fuzzyLink: false });

function loadPost(slug) {
  const raw = readFileSync(`posts/${slug}/FINAL_POST.md`, "utf8");
  const [, front, body] = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = (key) => front.match(new RegExp(`^${key}:\\s*(.*)$`, "m"))?.[1].trim();
  const text = speechText(meta("title"), body);
  return {
    slug,
    text,
    hash: createHash("sha256").update(`${VOICE}\n${MODEL}\n${text}`).digest("hex"),
    published: meta("draft") !== "true" && meta("archive") !== "true" && !meta("external"),
    rating: Number(meta("rating")) || 3,
  };
}

// What a narrator would read: the title, headings and prose. Left out: footnote markers and
// the Notes and Sources sections, collapsed asides, code and prompt fences, tables, images,
// math, raw HTML and `<!-- include -->`d excerpts.
function speechText(title, body) {
  const blocks = [title + "."];
  let inTable = false;
  let inAside = false; // a collapsed <details> box
  for (const tok of md.parse(body, {})) {
    if (tok.type === "footnote_block_open") break; // Notes: the tail of the token stream
    if (tok.type === "table_open") inTable = true;
    if (tok.type === "table_close") inTable = false;
    if (tok.type === "html_block") {
      if (tok.content.includes("<details")) inAside = true;
      if (tok.content.includes("</details>")) inAside = false;
    }
    if (tok.type !== "inline" || inTable || inAside) continue;

    let spoken = "";
    let bareUrl = false; // a pasted URL would be read out character by character: say its host
    for (const child of tok.children) {
      if (child.type === "link_open")
        bareUrl =
          ["linkify", "autolink"].includes(child.markup) &&
          child.attrGet("href").startsWith("http");
      else if (child.type === "link_close") bareUrl = false;
      else if (child.type === "softbreak" || child.type === "hardbreak") spoken += " ";
      else if (child.type === "code_inline") spoken += child.content;
      else if (child.type === "text")
        spoken += bareUrl ? new URL(child.content).hostname : child.content;
    }
    spoken = spoken.replace(/\s+/g, " ").trim();
    if (spoken) blocks.push(/[.!?:]["”’)]?$/.test(spoken) ? spoken : spoken + "."); // a heading needs a stop to get a pause
  }
  return blocks.join("\n\n");
}

async function generate(post, manifest) {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/stream?output_format=mp3_44100_${KBPS}`,
    {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ text: post.text, model_id: MODEL }),
    },
  );
  if (!res.ok) throw new Error(`${post.slug}: ElevenLabs ${res.status} ${await res.text()}`);
  const mp3 = Buffer.from(await res.arrayBuffer());
  const file = `listen/${post.slug}.mp3`;
  writeFileSync(file, mp3);
  execFileSync(
    "wrangler",
    [
      "r2",
      "object",
      "put",
      `${BUCKET}/${post.slug}.mp3`,
      "--file",
      file,
      "--content-type",
      "audio/mpeg",
      "--remote",
    ],
    { stdio: "ignore" },
  );
  // Constant bitrate, so the length follows from the size.
  manifest[post.slug] = { hash: post.hash, seconds: Math.round((mp3.length * 8) / (KBPS * 1000)) };
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + "\n"); // after every post: a failed run keeps what it paid for
  console.log(
    `${post.slug}: ${post.text.length} chars -> ${(mp3.length / 1e6).toFixed(1)} MB, ${res.headers.get("character-cost")} credits`,
  );
}

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const args = process.argv.slice(2);
const isStale = (post) => manifest[post.slug]?.hash !== post.hash;
const publishedPosts = () =>
  readdirSync("posts")
    .filter((slug) => existsSync(`posts/${slug}/FINAL_POST.md`))
    .map(loadPost)
    .filter((post) => post.published);

if (args[0] === "--text") {
  console.log(loadPost(args[1]).text);
} else if (args.length === 0) {
  const posts = publishedPosts();
  for (const post of posts) {
    const state = !manifest[post.slug] ? "none" : isStale(post) ? "stale" : "ok";
    console.log(
      `${state.padEnd(6)}${"★".repeat(post.rating).padEnd(6)}${String(post.text.length).padStart(7)}  ${post.slug}`,
    );
  }
  const owed = posts.filter(isStale).reduce((sum, post) => sum + post.text.length, 0);
  console.log(`\n${owed} chars to generate for --all`);
} else {
  const posts = args[0] === "--all" ? publishedPosts().filter(isStale) : args.map(loadPost);
  // Three at a time: ElevenLabs caps concurrent requests per plan.
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (posts.length) await generate(posts.shift(), manifest);
    }),
  );
}
