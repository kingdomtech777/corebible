#!/usr/bin/env node
// Build CoreBible shards, manifest and seed from the extracted canonical text.
//
// The full 66-book corpus is hashed (so textRoot is a real archive identity),
// but only the requested books are encoded into shards for this spike.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { sha256, sha256Hex } from "./hash.mjs";
import { encodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { canonicalBookBytes, decodeBook, encodeBook } from "../src/codec/book.mjs";
import { bookLeafHash, merkleRoot, manifestPreimage } from "../src/codec/merkle.mjs";
import {
  bytesEqual,
  bytesToHex,
  canonicalJson,
  cidv1Raw,
  compareUtf8,
  tokenizeVerse,
  utf8,
} from "../src/codec/util.mjs";

const ROOT = process.cwd();
const BUILD = join(ROOT, "data/build");
const DIST = join(ROOT, "dist/kjv");
const SOURCE_COMMIT = "d490be7e34762deb2c76cb2c1306d4808e27890d";
const SOURCE_PATH = "kjv.osis.xml";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function parseCanonical(path = join(BUILD, "canonical.txt")) {
  const text = readFileSync(path, "utf8");
  const books = new Map();
  for (const line of text.split("\n")) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    if (tab < 0) throw new Error(`bad canonical line: ${line.slice(0, 40)}`);
    const ref = line.slice(0, tab);
    const verseText = line.slice(tab + 1);
    const sp = ref.indexOf(" ");
    const usfm = ref.slice(0, sp);
    const [c, v] = ref.slice(sp + 1).split(":").map(Number);
    if (!books.has(usfm)) books.set(usfm, []);
    books.get(usfm).push({ c, v, text: verseText });
  }
  return books;
}

export function buildDictionary(books) {
  const counts = new Map();
  for (const verses of books.values()) {
    for (const verse of verses) {
      for (const { t } of tokenizeVerse(verse.text)) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
  }
  const tokens = [...counts.keys()].sort(
    (a, b) => counts.get(b) - counts.get(a) || compareUtf8(a, b),
  );
  return { tokens, counts };
}

function sizeReport(label, raw, gz, xz) {
  return {
    label,
    raw,
    gzip: gz,
    xz: xz ?? null,
    ratio: raw > 0 ? Number((raw / (gz || 1)).toFixed(2)) : null,
  };
}

function xzSize(bytes) {
  try {
    return execFileSync("xz", ["-9e", "-c"], { input: bytes, maxBuffer: 64 * 1024 * 1024 }).length;
  } catch {
    return null;
  }
}

function gz(bytes) {
  return gzipSync(bytes, { level: 9 });
}

function write(path, bytes) {
  writeFileSync(path, bytes);
}

function main() {
  const bookMeta = readJson(join(BUILD, "books.json"));
  const extract = readJson(join(BUILD, "extract-report.json"));
  const books = parseCanonical();
  if (bookMeta.length !== 66) throw new Error("expected 66 books");

  // Validate the parsed corpus against the extractor's counts.
  let verseTotal = 0;
  let tokenTotal = 0;
  for (const meta of bookMeta) {
    const verses = books.get(meta.usfm);
    if (!verses) throw new Error(`missing book ${meta.usfm}`);
    if (verses.length !== meta.verses) {
      throw new Error(`${meta.usfm}: ${verses.length} verses, expected ${meta.verses}`);
    }
    verseTotal += verses.length;
    for (const v of verses) tokenTotal += tokenizeVerse(v.text).length;
  }
  if (verseTotal !== extract.verses) throw new Error("verse total mismatch");
  if (tokenTotal !== extract.tokens) throw new Error("token total mismatch");

  const { tokens, counts } = buildDictionary(books);
  if (tokens.length !== extract.distinct_tokens) {
    throw new Error(`dictionary ${tokens.length}, expected ${extract.distinct_tokens}`);
  }
  const countsArray = tokens.map((t) => counts.get(t));
  const dictionary = prepareDictionary(tokens, countsArray);
  const dictRaw = encodeDictionary(tokens, countsArray);
  const dictGz = gz(dictRaw);
  const dictRoot = sha256(dictRaw);
  const dictArtifact = sha256(dictGz);

  mkdirSync(join(DIST, "books"), { recursive: true });
  mkdirSync(join(DIST, "layers"), { recursive: true });
  write(join(DIST, "dictionary.cbd.gz"), dictGz);

  const published = ["PHM", "JHN", "JON"];
  const shards = new Map();
  for (const usfm of published) {
    const meta = bookMeta.find((b) => b.usfm === usfm);
    const verses = books.get(usfm);
    const canonicalBytes = canonicalBookBytes(usfm, verses);
    const leaf = bookLeafHash(usfm, canonicalBytes, sha256);
    const encoded = encodeBook({
      usfm, verses, dictionary, canonicalHash: leaf, structure: meta.structure,
    });
    const decoded = decodeBook(encoded.bytes, dictionary, meta.structure);
    if (!bytesEqual(decoded.canonicalBytes, canonicalBytes)) {
      throw new Error(`${usfm}: round-trip canonical mismatch`);
    }
    const decodedLeaf = bookLeafHash(usfm, decoded.canonicalBytes, sha256);
    if (!bytesEqual(decodedLeaf, leaf)) throw new Error(`${usfm}: leaf mismatch`);
    if (!bytesEqual(decoded.canonicalHash, leaf)) throw new Error(`${usfm}: header hash mismatch`);
    write(join(DIST, "books", `${usfm}.cbb`), encoded.bytes);
    shards.set(usfm, {
      bytes: encoded.bytes,
      canonicalBytes,
      leaf,
      artifact: sha256(encoded.bytes),
      totalTokens: encoded.totalTokens,
      streamBytes: encoded.streamBytes,
    });
  }

  // Annotations for the published book(s), as a separate verifiable layer.
  const annLines = readFileSync(join(BUILD, "annotations.jsonl"), "utf8").split("\n").filter(Boolean);
  const layers = {};
  for (const usfm of published) {
    const records = annLines.map((l) => JSON.parse(l)).filter((r) => r.b === usfm);
    if (records.length === 0) continue;
    const raw = utf8(canonicalJson({ usfm, records }));
    const z = gz(raw);
    write(join(DIST, "layers", `${usfm}.annotations.json.gz`), z);
    layers[usfm] = {
      codec: "annotations/1",
      compression: "gzip",
      artifact: bytesToHex(sha256(z)),
      artifactBytes: z.length,
      sha256: bytesToHex(sha256(raw)),
      bytes: raw.length,
      records: records.length,
      cid: cidv1Raw(sha256(z)),
    };
  }

  // Shared Strong's lexicon layer (STEPBible TBESG, CC BY 4.0), filtered to
  // the Strong's numbers used by the published books.
  const lexiconPath = join(BUILD, "lexicon.json");
  if (existsSync(lexiconPath)) {
    const lexicon = JSON.parse(readFileSync(lexiconPath, "utf8"));
    const raw = utf8(canonicalJson(lexicon));
    const z = gz(raw);
    write(join(DIST, "layers", "lexicon.json.gz"), z);
    const sourceList = Object.values(lexicon.sources ?? {});
    layers.lexicon = {
      codec: "lexicon/1",
      source: sourceList.map((s) => s.name).join(" + "),
      sources: lexicon.sources,
      license: "CC BY 4.0",
      attribution: lexicon.attribution,
      books: lexicon.books,
      entries: Object.keys(lexicon.entries).length,
      missing: (lexicon.missing?.grc?.length ?? 0) + (lexicon.missing?.hbo?.length ?? 0),
      compression: "gzip",
      artifact: bytesToHex(sha256(z)),
      artifactBytes: z.length,
      sha256: bytesToHex(sha256(raw)),
      bytes: raw.length,
      cid: cidv1Raw(sha256(z)),
    };
  }

  // Full-corpus Merkle root and per-book identities.
  const leaves = [];
  const manifestBooks = [];
  for (const meta of bookMeta) {
    const verses = books.get(meta.usfm);
    const canonicalBytes = canonicalBookBytes(meta.usfm, verses);
    const leaf = bookLeafHash(meta.usfm, canonicalBytes, sha256);
    leaves.push(leaf);
    const entry = {
      usfm: meta.usfm,
      name: meta.name,
      chapters: meta.chapters,
      verses: verses.length,
      bytes: canonicalBytes.length,
      sha256: bytesToHex(leaf),
      structure: meta.structure,
    };
    const shard = shards.get(meta.usfm);
    if (shard) {
      entry.codec = "CB-BOOK/4";
      entry.artifact = bytesToHex(shard.artifact);
      entry.artifactBytes = shard.bytes.length;
      entry.cid = cidv1Raw(shard.artifact);
    }
    manifestBooks.push(entry);
  }
  const textRoot = merkleRoot(leaves, sha256);

  const canonicalRaw = readFileSync(join(BUILD, "canonical.txt"));
  const canonicalGz = gz(canonicalRaw);
  const canonicalXz = xzSize(canonicalRaw);

  const sourceBytes = existsSync(join(ROOT, "data/source", SOURCE_PATH))
    ? readFileSync(join(ROOT, "data/source", SOURCE_PATH))
    : null;

  const manifest = {
    spec: "corebible/1",
    edition: {
      name: "King James Version",
      base: "1769 Oxford / Blayney",
      source: "CrossWire KJV 3.1",
      language: "en",
      license: "KJV text public domain outside the UK; in the UK rights are vested in the Crown and administered by the Crown's patentee (Cambridge University Press); CrossWire annotations GPL",
      license_note: "UK: royal prerogative/letters patent, not ordinary copyright; permission is needed to print, publish or import the complete Authorized Version. 2039 is a transitional cut-off cited by some sources, not a settled expiry. Outside the UK the KJV is public domain.",
    },
    source: {
      repo: "https://gitlab.com/crosswire-bible-society/kjv",
      commit: SOURCE_COMMIT,
      path: SOURCE_PATH,
      sha256: sourceBytes ? sha256Hex(sourceBytes) : extract.source_sha256,
      extraction: "CB-TEXT/1",
      note: "Psalm superscriptions included; NT subscription colophons and Psalm 119 acrostic headings excluded",
    },
    canonical: {
      codec: "CB-TEXT/1",
      sha256: sha256Hex(canonicalRaw),
      bytes: canonicalRaw.length,
      books: 66,
      chapters: extract.chapters,
      verses: extract.verses,
      tokens: extract.tokens,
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
    codec: {
      id: "CB-BOOK/4",
      alphabet: tokens.length,
      model: "ppm-order1/1",
      order0: "static-corpus-frequency/CB-DICT/1",
      spacing: "kjv/1",
    },
    books: manifestBooks,
    layers,
    publishedBooks: published,
    renderer: {},
  };

  // Renderer file hashes, when the files exist.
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
    root: manifest.root,
    manifest: {
      sha256: bytesToHex(manifestSha),
      cid: cidv1Raw(manifestSha),
      path: "manifest.json",
    },
    textRoot: manifest.canonical.textRoot,
    dictionary: manifest.dictionary,
    books: Object.fromEntries(
      published.map((usfm) => [usfm, manifest.books.find((b) => b.usfm === usfm)]),
    ),
    layers,
    renderer: manifest.renderer,
    gateways: [
      "http://localhost:8080/dist/",
      "https://ipfs.io/ipfs/",
      "https://dweb.link/ipfs/",
    ],
    recovery:
      "Fetch manifest.json and each shard, verify its sha256, decode it with the CB-BOOK/4 and CB-DICT/1 specs, and check the decoded canonical text against the book sha256. The textRoot is a Merkle root over all 66 book leaf hashes.",
  };
  write(join(DIST, "seed.json"), utf8(canonicalJson(seed)));
  write(join(DIST, "seed.txt"), utf8(
    [
      "CoreBible seed",
      "==============",
      `spec:      ${seed.spec}`,
      `root:      ${seed.root}`,
      `manifest:  ${seed.manifest.cid}`,
      `textRoot:  ${seed.textRoot}`,
      `dictionary:${seed.dictionary.cid} (${seed.dictionary.count} tokens)`,
      ...published.map((u) => `book ${u}:   ${seed.books[u].cid}`),
      "",
      "Verify: fetch the manifest, recompute its root, verify the dictionary and",
      "book shards by sha256, decode, and check the decoded text against the book",
      "sha256. The renderer does this before displaying anything.",
      "",
    ].join("\n"),
  ));

  const report = {
    textRoot: manifest.canonical.textRoot,
    manifestRoot: manifest.root,
    manifestBytes: manifestBytes.length,
    dictionary: sizeReport("dictionary", dictRaw.length, dictGz.length, null),
    canonical: sizeReport("canonical", canonicalRaw.length, canonicalGz.length, canonicalXz),
    books: published.map((u) => {
      const shard = shards.get(u);
      const raw = shard.canonicalBytes;
      return {
        usfm: u,
        canonicalBytes: raw.length,
        tokens: shard.totalTokens,
        shardBytes: shard.bytes.length,
        streamBytes: shard.streamBytes,
        gzip: gz(raw).length,
        xz: xzSize(raw),
        cid: cidv1Raw(shard.artifact),
      };
    }),
    layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, {
      bytes: v.bytes, artifactBytes: v.artifactBytes, records: v.records,
    }])),
  };
  write(join(DIST, "build-report.json"), utf8(JSON.stringify(report, null, 2) + "\n"));
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
