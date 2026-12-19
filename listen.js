// Narration audio for posts: reads a post aloud with ElevenLabs in each voice in VOICES, saves
// listen/<voice>/<slug>.mp3 and uploads it to the R2 bucket the Worker serves /listen/ from (the
// mp3s are too big for git; the local copy is gitignored and is what the dev server plays).
// build.js puts a Listen button per voice on every post that has an entry in listen/manifest.json.
// Not part of the build: run it by hand, it costs money per character.
//
//   npm run listen                    how long each published post is, and which are stale
//   npm run listen -- <slug> [...]    (re)generate these posts
//   npm run listen -- --all           generate every published post that is missing or stale
//   npm run listen -- --text <slug>   print the text that would be read, without generating
//   --voice <name>                    with <slug>s or --all: only that voice (a key of VOICES)
//
// `npm run listen` loads ELEVENLABS_API_KEY from .env (gitignored). "Stale" means the post's spoken text, the voice
// or the model changed since its audio was made. Each manifest entry also records `commit`, the
// last commit of FINAL_POST.md when the audio was made (with "+uncommitted" if the file differed).

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import katex from "@vscode/markdown-it-katex";
import cite from "./cite.js";
import claudeFence from "./claude-fence.js";

// Keys are the folder in listen/ and in R2, and the keys of each manifest entry. build.js labels them.
// eleven_v4 bills 0.44 credits a character, eleven_v4_turbo 0.22 (measured Dec 19, 2026); Robbie judged v4 worth it for his
// own voice (Dec 9, 2026), and Daniel stays on turbo so his existing narrations stay valid.
const VOICES = {
  robbie: { id: "EfrFA7RSfuJqf8o5iHd7", model: "eleven_v4" }, // "Robbie v1", Robbie's instant voice clone, made Dec 9, 2026
  daniel: { id: "onwK4e9ZLuTAKqWW03F9", model: "eleven_v4_turbo" }, // "Daniel", a stock British ElevenLabs voice
};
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
    published: meta("draft") !== "true" && meta("archive") !== "true" && !meta("external"),
    rating: Number(meta("rating")) || 3,
  };
}

const hashFor = (post, voice) =>
  createHash("sha256").update(`${VOICES[voice].id}\n${VOICES[voice].model}\n${post.text}`).digest("hex");

// Which version of the post the audio reads.
function commitOf(slug) {
  const file = `posts/${slug}/FINAL_POST.md`;
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("log", "-1", "--format=%h", "--", file) || "never-committed";
  return git("status", "--porcelain", "--", file) ? `${commit}+uncommitted` : commit;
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

async function generate({ post, voice }, manifest) {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICES[voice].id}/stream?output_format=mp3_44100_${KBPS}`,
    {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ text: post.text, model_id: VOICES[voice].model }),
    },
  );
  if (!res.ok) throw new Error(`${post.slug} (${voice}): ElevenLabs ${res.status} ${await res.text()}`);
  const mp3 = Buffer.from(await res.arrayBuffer());
  const key = `${voice}/${post.slug}.mp3`;
  mkdirSync(`listen/${voice}`, { recursive: true });
  writeFileSync(`listen/${key}`, mp3);
  execFileSync(
    "wrangler",
    [
      "r2",
      "object",
      "put",
      `${BUCKET}/${key}`,
      "--file",
      `listen/${key}`,
      "--content-type",
      "audio/mpeg",
      "--remote",
    ],
    { stdio: "ignore" },
  );
  manifest[post.slug] ??= {};
  manifest[post.slug][voice] = {
    hash: hashFor(post, voice),
    seconds: Math.round((mp3.length * 8) / (KBPS * 1000)), // constant bitrate, so the length follows from the size
    commit: commitOf(post.slug),
  };
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + "\n"); // after every post: a failed run keeps what it paid for
  console.log(
    `${post.slug} (${voice}): ${post.text.length} chars -> ${(mp3.length / 1e6).toFixed(1)} MB, ${res.headers.get("character-cost")} credits`,
  );
}

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const args = process.argv.slice(2);
const voiceFlag = args.indexOf("--voice");
const voices = voiceFlag === -1 ? Object.keys(VOICES) : args.splice(voiceFlag, 2).slice(1);
if (!voices.every((voice) => voice in VOICES)) throw new Error(`--voice: one of ${Object.keys(VOICES)}`);
const stateOf = (post, voice) =>
  !manifest[post.slug]?.[voice] ? "none" : manifest[post.slug][voice].hash !== hashFor(post, voice) ? "stale" : "ok";
const publishedPosts = () =>
  readdirSync("posts")
    .filter((slug) => existsSync(`posts/${slug}/FINAL_POST.md`))
    .map(loadPost)
    .filter((post) => post.published);

if (args[0] === "--text") {
  console.log(loadPost(args[1]).text);
} else if (args.length === 0) {
  const posts = publishedPosts();
  console.log(`${Object.keys(VOICES).map((voice) => voice.padEnd(7)).join("")}rating  chars  slug`);
  for (const post of posts) {
    const states = Object.keys(VOICES).map((voice) => stateOf(post, voice).padEnd(7));
    console.log(
      `${states.join("")}${"★".repeat(post.rating).padEnd(6)}${String(post.text.length).padStart(7)}  ${post.slug}`,
    );
  }
  for (const voice of Object.keys(VOICES)) {
    const owed = posts.filter((post) => stateOf(post, voice) !== "ok");
    const chars = owed.reduce((sum, post) => sum + post.text.length, 0);
    console.log(`${voice}: ${owed.length} posts, ${chars} chars to generate for --all`);
  }
} else {
  const jobs =
    args[0] === "--all"
      ? publishedPosts()
          .sort((a, b) => b.rating - a.rating) // best posts first, in case the credits run out
          .flatMap((post) => voices.map((voice) => ({ post, voice })))
          .filter(({ post, voice }) => stateOf(post, voice) !== "ok")
      : args.map(loadPost).flatMap((post) => voices.map((voice) => ({ post, voice })));
  // Three at a time: ElevenLabs caps concurrent requests per plan. A failed job (e.g. out of
  // credits) is reported and skipped, so it can't abort the others mid-request.
  let failed = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (jobs.length)
        await generate(jobs.shift(), manifest).catch((err) => {
          failed++;
          console.error(err.message);
        });
    }),
  );
  if (failed) process.exitCode = 1;
}
