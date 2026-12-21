#!/usr/bin/env node
// Build the complete BSB edition as the core distribution (dist/).
//
// BSB was dedicated to the public domain on 30 April 2023; the Strong's-tagged
// USJ release is CC0. The edition uses standard Strong's numbers (H1-H8674 /
// G1-G5624), standard Protestant versification with 16 critical-text verses
// omitted, and the bsb/1 spacing profile with a small exception list.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

import { sha256, sha256Hex } from "./hash.mjs";
import { parseCanonical, buildDictionary } from "./build.mjs";
import { encodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { buildPrior, decodePrior, encodePrior } from "../src/codec/prior.mjs";
import { canonicalBookBytes, decodeBook, encodeBook } from "../src/codec/book.mjs";
import { bookLeafHash, merkleRoot, manifestPreimage } from "../src/codec/merkle.mjs";
import {
  bytesEqual,
  bytesToHex,
  canonicalJson,
  cidv1Raw,
  utf8,
} from "../src/codec/util.mjs";

const ROOT = process.cwd();
const SRC = join(ROOT, "data/build-bsb");
const DIST = join(ROOT, "dist");
const ZIP_SHA = "428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3";
const ZIP = "BSB_strongs_usj.zip";
const TAG = "v5.24";

function gz(bytes) {
  return gzipSync(bytes, { level: 9 });
}

function write(path, bytes) {
  writeFileSync(path, bytes);
}

function layerFromJson(json, path, kind) {
  const raw = utf8(canonicalJson(json));
  const z = gz(raw);
  write(path, z);
  return {
    codec: kind,
    compression: "gzip",
    artifact: bytesToHex(sha256(z)),
    artifactBytes: z.length,
    sha256: bytesToHex(sha256(raw)),
    bytes: raw.length,
    cid: cidv1Raw(sha256(z)),
  };
}

function main() {
  const bookMeta = JSON.parse(readFileSync(join(SRC, "books.json"), "utf8"));
  const extract = JSON.parse(readFileSync(join(SRC, "extract-report.json"), "utf8"));
  const books = parseCanonical(join(SRC, "canonical.txt"));
  if (bookMeta.length !== 66) throw new Error(`expected 66 BSB books, got ${bookMeta.length}`);

  const { tokens, counts } = buildDictionary(books);
  const countsArray = tokens.map((t) => counts.get(t));
  const dictionary = prepareDictionary(tokens, countsArray);
  const dictRaw = encodeDictionary(tokens, countsArray);
  const dictGz = gz(dictRaw);
  const dictRoot = sha256(dictRaw);
  const dictArtifact = sha256(dictGz);

  const priorModel = buildPrior(books, dictionary, { contexts: 2048, successors: 4 });
  const priorRaw = encodePrior(priorModel);
  const priorGz = gz(priorRaw);
  const priorRoot = sha256(priorRaw);
  const priorArtifact = sha256(priorGz);
  const prior = { hash: priorRoot, maps: decodePrior(priorRaw).maps };

  mkdirSync(join(DIST, "books"), { recursive: true });
  mkdirSync(join(DIST, "layers"), { recursive: true });
  write(join(DIST, "dictionary.cbd.gz"), dictGz);
  write(join(DIST, "prior.cbp.gz"), priorGz);

  const entries = [];
  const leaves = [];
  let totalTokens = 0;
  let totalVerses = 0;
  let totalExceptions = 0;

  for (const meta of bookMeta) {
    const verses = books.get(meta.usfm);
    if (!verses) throw new Error(`missing BSB book ${meta.usfm}`);
    if (verses.length !== meta.verses) {
      throw new Error(`${meta.usfm}: ${verses.length} verses, expected ${meta.verses}`);
    }
    const canonicalBytes = canonicalBookBytes(meta.usfm, verses);
    const leaf = bookLeafHash(meta.usfm, canonicalBytes, sha256);
    const encoded = encodeBook({
      usfm: meta.usfm,
      verses,
      dictionary,
      canonicalHash: leaf,
      structure: meta.structure,
      omitted: meta.omitted ?? [],
      spacing: "bsb/1",
      prior,
    });
    const decoded = decodeBook(encoded.bytes, dictionary, meta.structure, meta.omitted ?? [], prior);
    if (!bytesEqual(decoded.canonicalBytes, canonicalBytes)) {
      throw new Error(`${meta.usfm}: round-trip canonical mismatch`);
    }
    const decodedLeaf = bookLeafHash(meta.usfm, decoded.canonicalBytes, sha256);
    if (!bytesEqual(decodedLeaf, leaf)) throw new Error(`${meta.usfm}: leaf mismatch`);
    write(join(DIST, "books", `${meta.usfm}.cbb`), encoded.bytes);
    const artifact = sha256(encoded.bytes);
    leaves.push(leaf);
    totalTokens += encoded.totalTokens;
    totalVerses += verses.length;
    totalExceptions += encoded.exceptionCount;
    entries.push({
      usfm: meta.usfm,
      name: meta.name,
      chapters: meta.chapters,
      verses: verses.length,
      bytes: canonicalBytes.length,
      sha256: bytesToHex(leaf),
      structure: meta.structure,
      ...(meta.omitted?.length ? { omitted: meta.omitted } : {}),
      codec: "CB-BOOK/4",
      artifact: bytesToHex(artifact),
      artifactBytes: encoded.bytes.length,
      cid: cidv1Raw(artifact),
    });
  }
  const textRoot = merkleRoot(leaves, sha256);

  // One annotation layer per book.
  const annLines = readFileSync(join(SRC, "annotations.jsonl"), "utf8").split("\n").filter(Boolean);
  const byBook = new Map();
  for (const line of annLines) {
    const rec = JSON.parse(line);
    if (!byBook.has(rec.b)) byBook.set(rec.b, []);
    byBook.get(rec.b).push(rec);
  }
  const layers = {};
  for (const meta of bookMeta) {
    const records = byBook.get(meta.usfm) ?? [];
    if (records.length === 0) throw new Error(`${meta.usfm}: no annotations`);
    const layer = layerFromJson(
      { usfm: meta.usfm, records },
      join(DIST, "layers", `${meta.usfm}.annotations.json.gz`),
      "annotations/1",
    );
    layer.records = records.length;
    layers[meta.usfm] = layer;
  }

  const lexiconPath = join(SRC, "lexicon.json");
  if (existsSync(lexiconPath)) {
    const lexicon = JSON.parse(readFileSync(lexiconPath, "utf8"));
    const lex = layerFromJson(lexicon, join(DIST, "layers", "lexicon.json.gz"), "lexicon/1");
    const sourceList = Object.values(lexicon.sources ?? {});
    layers.lexicon = {
      ...lex,
      source: sourceList.map((s) => s.name).join(" + "),
      sources: lexicon.sources,
      license: "CC BY 4.0",
      attribution: lexicon.attribution,
      books: lexicon.books,
      entries: Object.keys(lexicon.entries).length,
      missing: (lexicon.missing?.grc?.length ?? 0) + (lexicon.missing?.hbo?.length ?? 0),
    };
  }

  const manifest = {
    spec: "corebible/1",
    edition: {
      name: "Berean Standard Bible",
      base: "BSB 5.24",
      source: "BSB Publishing",
      language: "en",
      license: "CC0 1.0 / public domain",
      license_note: "Dedicated to the public domain on 30 April 2023; all uses are freely permitted. The 'Berean' name is not used for modified texts.",
    },
    source: {
      repo: "https://github.com/BSB-publishing/bsb2usfm",
      tag: TAG,
      path: ZIP,
      sha256: ZIP_SHA,
      extraction: "CB-TEXT/1",
      note: "Headings, notes, footnote chars and references excluded. Standard Protestant versification with 16 critical-text verses omitted.",
    },
    canonical: {
      codec: "CB-TEXT/1",
      sha256: sha256Hex(readFileSync(join(SRC, "canonical.txt"))),
      bytes: readFileSync(join(SRC, "canonical.txt")).length,
      books: 66,
      chapters: extract.chapters,
      verses: totalVerses,
      tokens: extract.tokens,
      omittedVerses: extract.omitted_verses,
      textRoot: bytesToHex(textRoot),
    },
    dictionary: {
      codec: "CB-DICT/1",
      count: tokens.length,
      sha256: bytesToHex(dictRoot),
      artifact: bytesToHex(dictArtifact),
      artifactBytes: dictGz.length,
      compression: "gzip",
      cid: cidv1Raw(dictArtifact),
    },
    prior: {
      codec: "CBP1",
      contexts: priorModel.contextCount,
      successors: priorModel.maxSuccessors,
      sha256: bytesToHex(priorRoot),
      artifact: bytesToHex(priorArtifact),
      artifactBytes: priorGz.length,
      compression: "gzip",
      cid: cidv1Raw(priorArtifact),
    },
    codec: {
      id: "CB-BOOK/4",
      alphabet: tokens.length,
      model: "ppm-order1/1",
      order0: "static-corpus-frequency/CB-DICT/1",
      prior: "CBP1",
      spacing: "bsb/1",
    },
    books: entries,
    layers,
    publishedBooks: bookMeta.map((b) => b.usfm),
    renderer: {},
  };

  const rendererFiles = [
    "src/renderer/index.html",
    "src/renderer/style.css",
    "src/renderer/app.mjs",
    "src/codec/util.mjs",
    "src/codec/range.mjs",
    "src/codec/book.mjs",
    "src/codec/dict.mjs",
    "src/codec/merkle.mjs",
    "src/codec/prior.mjs",
  ];
  for (const f of rendererFiles) {
    const p = join(ROOT, f);
    if (existsSync(p)) manifest.renderer[f] = sha256Hex(readFileSync(p));
  }

  const withoutRoot = { ...manifest };
  const root = sha256(manifestPreimage(withoutRoot, canonicalJson));
  manifest.root = bytesToHex(root);
  const manifestBytes = utf8(canonicalJson(manifest));
  write(join(DIST, "manifest.json"), manifestBytes);
  const manifestSha = sha256(manifestBytes);

  const seed = {
    spec: "corebible/1",
    edition: "bsb",
    root: manifest.root,
    manifest: { sha256: bytesToHex(manifestSha), cid: cidv1Raw(manifestSha), path: "manifest.json" },
    textRoot: manifest.canonical.textRoot,
    dictionary: manifest.dictionary,
    prior: manifest.prior,
    books: manifest.books,
    layers,
    renderer: manifest.renderer,
    gateways: ["http://localhost:8080/dist/", "https://ipfs.io/ipfs/", "https://dweb.link/ipfs/"],
    recovery: "Fetch manifest.json and each shard, verify its sha256, decode with CB-BOOK/4 and CB-DICT/1, and check the decoded canonical text against the book sha256.",
  };
  write(join(DIST, "seed.json"), utf8(canonicalJson(seed)));
  write(join(DIST, "seed.txt"), utf8([
    "CoreBible seed — Berean Standard Bible",
    `root:      ${seed.root}`,
    `manifest:  ${seed.manifest.cid}`,
    `textRoot:  ${seed.textRoot}`,
    `dictionary:${seed.dictionary.cid} (${seed.dictionary.count} tokens)`,
    `books:     ${manifest.publishedBooks.length}`,
    "",
  ].join("\n")));

  // BSB is the core edition. The index keeps room for future editions.
  write(join(DIST, "editions.json"), utf8(canonicalJson({
    editions: [{ id: "bsb", label: "Berean Standard Bible", path: "/dist" }],
  })));

  const report = {
    edition: "bsb",
    root: manifest.root,
    textRoot: manifest.canonical.textRoot,
    manifestBytes: manifestBytes.length,
    canonicalBytes: manifest.canonical.bytes,
    books: entries.length,
    chapters: extract.chapters,
    verses: totalVerses,
    omittedVerses: extract.omitted_verses,
    tokens: totalTokens,
    exceptions: totalExceptions,
    dictionary: { raw: dictRaw.length, gzip: dictGz.length, entries: tokens.length },
    prior: { raw: priorRaw.length, gzip: priorGz.length, contexts: priorModel.contextCount },
    shardBytes: entries.reduce((a, b) => a + b.artifactBytes, 0),
    layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, {
      bytes: v.bytes, artifactBytes: v.artifactBytes, entries: v.entries, records: v.records,
    }])),
  };
  write(join(DIST, "build-report.json"), utf8(JSON.stringify(report, null, 2) + "\n"));
  console.log(JSON.stringify({
    ...report,
    layers: { count: Object.keys(layers).length },
  }, null, 2));
}

main();
