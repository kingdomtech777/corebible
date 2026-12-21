import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { RangeDecoder, RangeEncoder } from "../src/codec/range.mjs";
import {
  bytesEqual,
  bytesToHex,
  joinsFromText,
  predictedJoin,
  renderTokens,
  tokenizeVerse,
} from "../src/codec/util.mjs";
import { decodeDictionary, encodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { canonicalBookBytes, decodeBook, encodeBook } from "../src/codec/book.mjs";
import { bookLeafHash } from "../src/codec/merkle.mjs";
import { parseCanonical, buildDictionary } from "../tools/build.mjs";
import { sha256 } from "../tools/hash.mjs";

const SRC = join(process.cwd(), "data/build-bsb");
const books = parseCanonical(join(SRC, "canonical.txt"));
const { tokens, counts } = buildDictionary(books);
const countsArray = tokens.map((t) => counts.get(t));
const dictionary = prepareDictionary(tokens, countsArray);
const bookMeta = JSON.parse(readFileSync(join(SRC, "books.json"), "utf8"));

test("BSB spacing profile + exceptions reproduce every verse", () => {
  let n = 0;
  let exceptions = 0;
  for (const [usfm, verses] of books) {
    for (const verse of verses) {
      const toks = tokenizeVerse(verse.text);
      const joins = joinsFromText(verse.text, toks);
      const overrides = new Map();
      for (let i = 1; i < toks.length; i++) {
        const predicted = predictedJoin(toks[i - 1].t, toks[i].t, "bsb/1");
        if (joins[i] !== predicted) {
          overrides.set(i, joins[i]);
          exceptions++;
        }
      }
      assert.equal(
        renderTokens(toks.map((x) => x.t), "bsb/1", overrides),
        verse.text,
        `${usfm} ${verse.c}:${verse.v}`,
      );
      n++;
    }
  }
  assert.equal(n, 31086);
  assert.ok(exceptions > 0);
});

test("range coder binary round-trip", () => {
  let seed = 7;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const enc = new RangeEncoder();
  const probs = [];
  const bits = [];
  for (let i = 0; i < 20000; i++) {
    const p = 1 + Math.floor(rnd() * 2046);
    const b = rnd() < 0.5 ? 0 : 1;
    enc.encodeBit(p, b);
    probs.push(p);
    bits.push(b);
  }
  const dec = new RangeDecoder(enc.finish());
  for (let i = 0; i < bits.length; i++) {
    assert.equal(dec.decodeBit(probs[i]), bits[i]);
  }
});

test("range coder multi-symbol round-trip", () => {
  let seed = 99;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const enc = new RangeEncoder();
  const seq = [];
  for (let i = 0; i < 20000; i++) {
    const total = 2 + Math.floor(rnd() * 500);
    const cum = Math.floor(rnd() * total);
    const freq = 1 + Math.floor(rnd() * (total - cum));
    enc.encodeSymbol(cum, freq, total);
    seq.push({ total, cum, freq });
  }
  const dec = new RangeDecoder(enc.finish());
  for (const s of seq) {
    const target = dec.decodeTarget(s.total);
    assert.ok(target >= s.cum && target < s.cum + s.freq);
    dec.consume(s.cum, s.freq);
  }
});

test("BSB dictionary round-trip", () => {
  const raw = encodeDictionary(tokens, countsArray);
  const got = decodeDictionary(raw);
  assert.deepEqual(got.tokens, tokens);
  assert.deepEqual(got.counts, countsArray);
  assert.ok(raw.length > 100000);
});

test("BSB books round-trip, including an omitted verse", () => {
  for (const usfm of ["GEN", "JON", "MAT"]) {
    const meta = bookMeta.find((b) => b.usfm === usfm);
    const verses = books.get(usfm);
    const canonical = canonicalBookBytes(usfm, verses);
    const leaf = bookLeafHash(usfm, canonical, sha256);
    const enc = encodeBook({
      usfm, verses, dictionary, canonicalHash: leaf,
      structure: meta.structure, omitted: meta.omitted ?? [], spacing: "bsb/1",
    });
    const dec = decodeBook(enc.bytes, dictionary, meta.structure, meta.omitted ?? []);
    assert.ok(bytesEqual(dec.canonicalBytes, canonical), `${usfm} canonical bytes`);
    assert.equal(bytesToHex(bookLeafHash(usfm, dec.canonicalBytes, sha256)), bytesToHex(leaf));
    if (usfm === "MAT") {
      assert.ok(!dec.verses.some((v) => v.c === 17 && v.v === 21));
      assert.ok(dec.verses.some((v) => v.c === 17 && v.v === 22));
    }
  }
});

test("synthetic PPM round-trip with punctuation and spacing", () => {
  const verses = [
    { c: 1, v: 1, text: "In the beginning God created the heaven and the earth." },
    { c: 1, v: 2, text: "And the earth was without form, and void; and darkness was upon the face of the deep." },
    { c: 1, v: 3, text: "And God said, Let there be light: and there was light." },
  ];
  const localCounts = new Map();
  for (const v of verses) {
    for (const { t } of tokenizeVerse(v.text)) localCounts.set(t, (localCounts.get(t) ?? 0) + 1);
  }
  const localTokens = [...localCounts.keys()].sort();
  const localDict = prepareDictionary(localTokens, localTokens.map((t) => localCounts.get(t)));
  const canonical = canonicalBookBytes("TST", verses);
  const leaf = bookLeafHash("TST", canonical, sha256);
  const enc = encodeBook({ usfm: "TST", verses, dictionary: localDict, canonicalHash: leaf, structure: [3] });
  const dec = decodeBook(enc.bytes, localDict, [3]);
  assert.ok(bytesEqual(dec.canonicalBytes, canonical));
  assert.equal(dec.verses[2].text, verses[2].text);
});
