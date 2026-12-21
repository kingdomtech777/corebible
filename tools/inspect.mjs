#!/usr/bin/env node
// Human-readable inspection of the published BSB archive.
//
//   node tools/inspect.mjs files
//   node tools/inspect.mjs manifest
//   node tools/inspect.mjs book GEN 1
//   node tools/inspect.mjs verse GEN 1 1
//   node tools/inspect.mjs lexicon H7225

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

import { sha256, sha256Hex } from "./hash.mjs";
import { decodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { decodeBook } from "../src/codec/book.mjs";
import { decodePrior } from "../src/codec/prior.mjs";

const ROOT = process.cwd();
const DIST = join(ROOT, "dist");
const MANIFEST = join(DIST, "manifest.json");

function loadManifest() {
  return JSON.parse(readFileSync(MANIFEST, "utf8"));
}

function loadDictionary(manifest) {
  const raw = gunzipSync(readFileSync(join(DIST, "dictionary.cbd.gz")));
  const { tokens, counts } = decodeDictionary(raw);
  return prepareDictionary(tokens, counts);
}

function loadPrior(manifest) {
  if (!manifest.prior) return null;
  const raw = gunzipSync(readFileSync(join(DIST, "prior.cbp.gz")));
  return { hash: sha256(raw), maps: decodePrior(raw).maps };
}

function loadBook(manifest, dictionary, usfm) {
  const entry = manifest.books.find((b) => b.usfm === usfm);
  if (!entry) throw new Error(`unknown book ${usfm}`);
  const prior = loadPrior(manifest);
  const shard = readFileSync(join(DIST, "books", `${usfm}.cbb`));
  return { entry, decoded: decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior) };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function cmdFiles() {
  const files = walk(DIST);
  let total = 0;
  for (const path of files) {
    const bytes = readFileSync(path);
    total += bytes.length;
    console.log(`${String(bytes.length).padStart(9)}  ${sha256Hex(bytes).slice(0, 16)}…  ${relative(DIST, path)}`);
  }
  console.log(`\n${files.length} files, ${total} bytes`);
}

function cmdManifest() {
  const m = loadManifest();
  console.log(JSON.stringify({
    edition: m.edition,
    root: m.root,
    textRoot: m.canonical.textRoot,
    canonical: m.canonical,
    dictionary: m.dictionary,
    codec: m.codec,
    books: m.books.length,
    publishedBooks: m.publishedBooks.length,
    layers: Object.keys(m.layers).length,
    firstBook: m.books[0],
  }, null, 2));
}

function cmdBook(args) {
  const usfm = args[0]?.toUpperCase();
  const chapter = args[1] ? Number(args[1]) : 1;
  if (!usfm) throw new Error("usage: inspect.mjs book <USFM> [chapter]");
  const manifest = loadManifest();
  const dictionary = loadDictionary(manifest);
  const { entry, decoded } = loadBook(manifest, dictionary, usfm);
  const verses = chapter === 0
    ? decoded.verses
    : decoded.verses.filter((v) => v.c === chapter);
  if (verses.length === 0) throw new Error(`no verses for ${usfm} ${chapter}`);
  console.log(`# ${entry.name} ${chapter === 0 ? "(all)" : chapter}`);
  console.log(`# canonical leaf ${entry.sha256}`);
  console.log(`# shard ${entry.artifactBytes} B, ${decoded.totalTokens} tokens`);
  for (const verse of verses) console.log(`${verse.c}:${verse.v}\t${verse.text}`);
}

function cmdVerse(args) {
  const usfm = args[0]?.toUpperCase();
  const c = Number(args[1]);
  const v = Number(args[2]);
  if (!usfm || !Number.isInteger(c) || !Number.isInteger(v)) {
    throw new Error("usage: inspect.mjs verse <USFM> <chapter> <verse>");
  }
  const manifest = loadManifest();
  const dictionary = loadDictionary(manifest);
  const { entry, decoded } = loadBook(manifest, dictionary, usfm);
  const verse = decoded.verses.find((x) => x.c === c && x.v === v);
  if (!verse) throw new Error(`verse ${usfm} ${c}:${v} is not present`);
  console.log(`${usfm} ${c}:${v}\t${verse.text}\n`);
  console.log("tokens:");
  verse.tokens.forEach((token, i) => console.log(`  [${i}] ${token}`));

  const annPath = join(DIST, "layers", `${usfm}.annotations.json.gz`);
  if (existsSync(annPath)) {
    const layer = JSON.parse(gunzipSync(readFileSync(annPath)).toString("utf8"));
    const record = layer.records.find((r) => r.c === c && r.v === v);
    if (record) {
      console.log("\nStrong's spans:");
      for (const [s, e, lemma] of record.w ?? []) {
        console.log(`  [${s},${e}) ${lemma}  →  ${verse.tokens.slice(s, e).join(" ")}`);
      }
      if (record.add?.length) {
        console.log("\nsupplied-word (italic) spans:");
        for (const [s, e] of record.add) console.log(`  [${s},${e})  →  ${verse.tokens.slice(s, e).join(" ")}`);
      }
      if (record.red?.length) {
        console.log("\nred-letter spans:");
        for (const [s, e] of record.red) console.log(`  [${s},${e})  →  ${verse.tokens.slice(s, e).join(" ")}`);
      }
    }
  }
  console.log(`\ncanonical leaf ${entry.sha256}`);
}

function cmdLexicon(args) {
  const raw = args[0];
  if (!raw) throw new Error("usage: inspect.mjs lexicon <H####|G####>");
  const m = raw.match(/^([GH])0*(\d+)/i);
  const key = m ? `${m[1].toUpperCase()}${Number(m[2])}` : raw;
  const lexicon = JSON.parse(gunzipSync(readFileSync(join(DIST, "layers", "lexicon.json.gz"))).toString("utf8"));
  const entry = lexicon.entries[key];
  if (!entry) throw new Error(`no lexicon entry for ${key}`);
  console.log(JSON.stringify(entry, null, 2));
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!existsSync(MANIFEST)) throw new Error("dist/manifest.json missing; run npm run build");
  switch (command) {
    case "files": cmdFiles(); break;
    case "manifest": cmdManifest(); break;
    case "book": cmdBook(args); break;
    case "verse": cmdVerse(args); break;
    case "lexicon": cmdLexicon(args); break;
    default:
      console.log("usage:");
      console.log("  node tools/inspect.mjs files");
      console.log("  node tools/inspect.mjs manifest");
      console.log("  node tools/inspect.mjs book <USFM> [chapter]");
      console.log("  node tools/inspect.mjs verse <USFM> <chapter> <verse>");
      console.log("  node tools/inspect.mjs lexicon <H####|G####>");
      process.exit(command ? 1 : 0);
  }
}

try {
  main();
} catch (err) {
  console.error(`inspect: ${err.message}`);
  process.exit(1);
}
