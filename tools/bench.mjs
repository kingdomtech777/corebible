#!/usr/bin/env node
// Encode every book independently and report the full-corpus total.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { sha256 } from "./hash.mjs";
import { parseCanonical, buildDictionary } from "./build.mjs";
import { encodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { canonicalBookBytes, decodeBook, encodeBook } from "../src/codec/book.mjs";
import { bookLeafHash } from "../src/codec/merkle.mjs";
import { bytesEqual } from "../src/codec/util.mjs";

const BUILD = join(process.cwd(), "data/build");
const meta = JSON.parse(readFileSync(join(BUILD, "books.json"), "utf8"));
const books = parseCanonical();
const { tokens, counts } = buildDictionary(books);
const dictionary = prepareDictionary(tokens, tokens.map((t) => counts.get(t)));

let streamTotal = 0;
let shardTotal = 0;
const perBook = [];
for (const b of meta) {
  const verses = books.get(b.usfm);
  const canonicalBytes = canonicalBookBytes(b.usfm, verses);
  const leaf = bookLeafHash(b.usfm, canonicalBytes, sha256);
  const enc = encodeBook({ usfm: b.usfm, verses, dictionary, canonicalHash: leaf, structure: b.structure });
  const dec = decodeBook(enc.bytes, dictionary, b.structure);
  if (!bytesEqual(dec.canonicalBytes, canonicalBytes)) throw new Error(`${b.usfm} mismatch`);
  streamTotal += enc.streamBytes;
  shardTotal += enc.bytes.length;
  perBook.push({ usfm: b.usfm, tokens: enc.totalTokens, stream: enc.streamBytes, shard: enc.bytes.length });
}

const dictRaw = encodeDictionary(tokens, tokens.map((t) => counts.get(t)));
const dictGz = gzipSync(dictRaw, { level: 9 }).length;
const canonical = readFileSync(join(BUILD, "canonical.txt"));
console.log(JSON.stringify({
  books: meta.length,
  tokens: streamTotal ? perBook.reduce((a, b) => a + b.tokens, 0) : 0,
  streamTotal,
  shardTotal,
  dictionaryRaw: dictRaw.length,
  dictionaryGzip: dictGz,
  totalWithDictionary: shardTotal + dictGz,
  canonicalRaw: canonical.length,
  canonicalGzip: gzipSync(canonical, { level: 9 }).length,
  perBook: perBook.sort((a, b) => b.shard - a.shard).slice(0, 8),
}, null, 2));
