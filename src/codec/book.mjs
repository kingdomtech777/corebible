// CB-BOOK/5: an independently decodable, order-1 PPM token stream.
//
// Header (unsigned LEB128 unless noted):
//   "CBB5" | version u8 | usfm[3] | flags u8 | spacingId u8
//   dictCount | priorHash[32] | canonicalHash[32] | canonicalBytesLen
//   verseCount | tokenCount[verseCount]
//   exceptionCount | { verseIndex, tokenIndex, joinBit } * exceptionCount
//   streamLen | stream
//
// The verse/chapter structure is shared metadata (the manifest's per-book
// `structure` array), so the shard stores only the token count for each verse.
//
// Token coding: order-1 PPM with PPM-C escapes. A context is the previous token
// rank; each context tracks successor counts. A hit is coded in the context
// interval; a miss codes an escape and then the token in the static order-0
// distribution supplied by the shared dictionary frequencies. Both sides update
// contexts identically, so the stream is deterministic.
//
// Spacing is a deterministic function of adjacent tokens (see predictedJoin),
// so no spacing bits are stored. The encoder verifies that the rule reproduces
// every verse exactly before emitting a shard.

import {
  ByteReader,
  ByteWriter,
  bytesEqual,
  renderTokens,
  tokenizeVerse,
  utf8,
  SPACING_IDS,
  SPACING_NAMES,
  joinsFromText,
  predictedJoin,
} from "./util.mjs";
import { RangeDecoder, RangeEncoder } from "./range.mjs";
import { clonePriorMaps } from "./prior.mjs";

const MAGIC = "CBB5";
const VERSION = 5;

class Fenwick {
  constructor(counts) {
    this.n = counts.length;
    this.counts = counts;
    this.tree = new Uint32Array(this.n + 1);
    this.total = 0;
    for (let i = 0; i < this.n; i++) {
      this.total += counts[i];
      this.add(i, counts[i]);
    }
  }

  add(i, delta) {
    for (let x = i + 1; x <= this.n; x += x & -x) this.tree[x] += delta;
  }

  prefix(i) {
    let s = 0;
    for (let x = i; x > 0; x -= x & -x) s += this.tree[x];
    return s;
  }

  find(target) {
    let idx = 0;
    let bit = 1;
    while (bit <= this.n) bit <<= 1;
    bit >>= 1;
    for (; bit; bit >>= 1) {
      const next = idx + bit;
      if (next <= this.n && this.tree[next] <= target) {
        idx = next;
        target -= this.tree[next];
      }
    }
    return idx;
  }
}

function refsFromStructure(structure, omitted = []) {
  if (!Array.isArray(structure) || structure.length === 0) {
    throw new Error("missing book structure");
  }
  const skip = new Map();
  for (const pair of omitted ?? []) {
    const [c, v] = pair;
    if (!Number.isInteger(c) || !Number.isInteger(v) || c < 1 || v < 1) {
      throw new Error("bad omitted verse");
    }
    if (!skip.has(c)) skip.set(c, new Set());
    skip.get(c).add(v);
  }
  const refs = [];
  for (let ci = 0; ci < structure.length; ci++) {
    const max = structure[ci];
    if (!Number.isInteger(max) || max < 0) throw new Error("bad chapter verse count");
    for (let v = 1; v <= max; v++) {
      if (!skip.get(ci + 1)?.has(v)) refs.push({ c: ci + 1, v });
    }
  }
  return refs;
}

function encodeOrder0(enc, fw, counts, rank) {
  const cum = fw.prefix(rank);
  const freq = counts[rank];
  if (!(freq > 0)) throw new Error("token has no order-0 frequency");
  enc.encodeSymbol(cum, freq, fw.total);
}

function decodeOrder0(dec, fw, counts) {
  const target = dec.decodeTarget(fw.total);
  const rank = fw.find(target);
  if (rank >= counts.length) throw new Error("order-0 symbol out of range");
  const cum = fw.prefix(rank);
  const freq = counts[rank];
  if (target < cum || target >= cum + freq) throw new Error("order-0 interval failure");
  dec.consume(cum, freq);
  return rank;
}

function encodePpm(enc, fw, counts, contexts, prev, rank) {
  const ctx = contexts.get(prev);
  if (!ctx) {
    encodeOrder0(enc, fw, counts, rank);
    contexts.set(prev, new Map([[rank, 1]]));
    return;
  }
  let sum = 0;
  let cum = 0;
  let count = 0;
  let found = false;
  for (const [s, c] of ctx) {
    if (s === rank) {
      found = true;
      cum = sum;
      count = c;
    }
    sum += c;
  }
  const distinct = ctx.size;
  const total = sum + distinct;
  if (found) {
    enc.encodeSymbol(cum, count, total);
    ctx.set(rank, count + 1);
  } else {
    enc.encodeSymbol(sum, distinct, total);
    encodeOrder0(enc, fw, counts, rank);
    ctx.set(rank, 1);
  }
}

function decodePpm(dec, fw, counts, contexts, prev) {
  const ctx = contexts.get(prev);
  if (!ctx) {
    const rank = decodeOrder0(dec, fw, counts);
    contexts.set(prev, new Map([[rank, 1]]));
    return rank;
  }
  let sum = 0;
  for (const c of ctx.values()) sum += c;
  const distinct = ctx.size;
  const total = sum + distinct;
  const target = dec.decodeTarget(total);
  if (target < sum) {
    let cum = 0;
    for (const [s, c] of ctx) {
      if (target < cum + c) {
        dec.consume(cum, c);
        ctx.set(s, c + 1);
        return s;
      }
      cum += c;
    }
    throw new Error("PPM interval failure");
  }
  dec.consume(sum, distinct);
  const rank = decodeOrder0(dec, fw, counts);
  ctx.set(rank, 1);
  return rank;
}

export function encodeBook({ usfm, verses, dictionary, canonicalHash, structure, omitted = [], spacing = "kjv/1", prior = null }) {
  if (usfm.length !== 3) throw new Error("usfm code must be 3 characters");
  if (!(canonicalHash instanceof Uint8Array) || canonicalHash.length !== 32) {
    throw new Error("canonicalHash must be 32 bytes");
  }
  const spacingId = SPACING_IDS[spacing];
  if (!spacingId) throw new Error(`unknown spacing profile: ${spacing}`);
  const priorHash = prior?.hash ?? new Uint8Array(32);
  if (!(priorHash instanceof Uint8Array) || priorHash.length !== 32) {
    throw new Error("prior hash must be 32 bytes");
  }
  const refs = refsFromStructure(structure, omitted);
  if (refs.length !== verses.length) throw new Error("structure/verse count mismatch");
  for (let i = 0; i < refs.length; i++) {
    if (verses[i].c !== refs[i].c || verses[i].v !== refs[i].v) {
      throw new Error(`structure/reference mismatch at ${usfm} ${refs[i].c}:${refs[i].v}`);
    }
  }

  const fw = new Fenwick(dictionary.counts);
  const dictMap = new Map();
  for (let i = 0; i < dictionary.tokens.length; i++) dictMap.set(dictionary.tokens[i], i);

  const enc = new RangeEncoder();
  const contexts = prior ? clonePriorMaps(prior.maps) : new Map();
  let prev = null;

  const tokenCounts = [];
  const verseExceptions = [];
  let totalTokens = 0;

  for (const verse of verses) {
    const toks = tokenizeVerse(verse.text);
    if (toks.length === 0) throw new Error(`empty verse ${usfm} ${verse.c}:${verse.v}`);
    const tokenTexts = toks.map((x) => x.t);
    const joins = joinsFromText(verse.text, toks);
    const overrides = new Map();
    for (let i = 1; i < toks.length; i++) {
      const predicted = predictedJoin(toks[i - 1].t, toks[i].t, spacing);
      if (joins[i] !== predicted) overrides.set(i, joins[i]);
    }
    if (renderTokens(tokenTexts, spacing, overrides) !== verse.text) {
      throw new Error(`spacing rule mismatch at ${usfm} ${verse.c}:${verse.v}`);
    }
    verseExceptions.push(overrides);
    for (const token of tokenTexts) {
      const rank = dictMap.get(token);
      if (rank === undefined) throw new Error(`token not in dictionary: ${token}`);
      if (prev === null) encodeOrder0(enc, fw, dictionary.counts, rank);
      else encodePpm(enc, fw, dictionary.counts, contexts, prev, rank);
      prev = rank;
    }
    tokenCounts.push(toks.length);
    totalTokens += toks.length;
  }

  const stream = enc.finish();
  const canonicalBytes = canonicalBookBytes(usfm, verses);
  const out = new ByteWriter();
  out.raw(utf8(MAGIC));
  out.u8(VERSION);
  out.raw(utf8(usfm));
  out.u8(0); // flags, reserved
  out.u8(spacingId);
  out.varint(dictionary.tokens.length);
  out.raw(priorHash);
  out.raw(canonicalHash);
  out.varint(canonicalBytes.length);
  out.varint(tokenCounts.length);
  for (const n of tokenCounts) out.varint(n);
  let exceptionCount = 0;
  for (const overrides of verseExceptions) exceptionCount += overrides.size;
  out.varint(exceptionCount);
  for (let vi = 0; vi < verseExceptions.length; vi++) {
    for (const [ti, join] of verseExceptions[vi]) {
      out.varint(vi);
      out.varint(ti);
      out.u8(join);
    }
  }
  out.varint(stream.length);
  out.raw(stream);

  return {
    bytes: out.finish(),
    canonicalBytes,
    totalTokens,
    streamBytes: stream.length,
    exceptionCount,
  };
}

export function canonicalBookBytes(usfm, verses) {
  let s = "";
  for (const v of verses) s += `${usfm} ${v.c}:${v.v}\t${v.text}\n`;
  return utf8(s);
}

export function decodeBook(bytes, dictionary, structure, omitted = [], prior = null) {
  const r = new ByteReader(bytes);
  if (new TextDecoder().decode(r.raw(4)) !== MAGIC) throw new Error("bad magic");
  const version = r.u8();
  if (version !== VERSION) throw new Error(`unsupported version ${version}`);
  const usfm = new TextDecoder().decode(r.raw(3));
  const flags = r.u8();
  if (flags !== 0) throw new Error("unsupported flags");
  const spacing = SPACING_NAMES[r.u8()];
  if (!spacing) throw new Error("unknown spacing profile");
  const dictCount = r.varint();
  if (dictCount !== dictionary.tokens.length) throw new Error("dictionary count mismatch");
  const priorHash = r.raw(32);
  if (prior) {
    if (!bytesEqual(priorHash, prior.hash)) throw new Error("prior hash mismatch");
  } else if (priorHash.some((b) => b !== 0)) {
    throw new Error("book requires a shared prior");
  }
  const canonicalHash = r.raw(32);
  const canonicalBytesLen = r.varint();
  const verseCount = r.varint();
  if (verseCount < 1 || verseCount > 100000) throw new Error("bad verse count");

  const tokenCounts = new Array(verseCount);
  let totalTokens = 0;
  for (let i = 0; i < verseCount; i++) {
    tokenCounts[i] = r.varint();
    if (tokenCounts[i] < 1) throw new Error("bad token count");
    totalTokens += tokenCounts[i];
  }
  const exceptionCount = r.varint();
  if (exceptionCount > totalTokens) throw new Error("bad exception count");
  const exceptions = Array.from({ length: verseCount }, () => new Map());
  for (let i = 0; i < exceptionCount; i++) {
    const vi = r.varint();
    const ti = r.varint();
    const join = r.u8();
    if (vi >= verseCount || ti < 1 || ti >= tokenCounts[vi]) {
      throw new Error("bad spacing exception");
    }
    if (join !== 0 && join !== 1) throw new Error("bad join bit");
    exceptions[vi].set(ti, join);
  }
  const streamLen = r.varint();
  const stream = r.raw(streamLen);
  if (r.remaining() !== 0) throw new Error("trailing bytes");

  const refs = refsFromStructure(structure, omitted);
  if (refs.length !== verseCount) throw new Error("structure/verse count mismatch");

  const fw = new Fenwick(dictionary.counts);
  const dec = new RangeDecoder(stream);
  const contexts = prior ? clonePriorMaps(prior.maps) : new Map();
  let prev = null;

  const verses = [];
  for (let vi = 0; vi < verseCount; vi++) {
    const toks = [];
    const joins = new Uint8Array(tokenCounts[vi]);
    for (let i = 0; i < tokenCounts[vi]; i++) {
      const rank = prev === null
        ? decodeOrder0(dec, fw, dictionary.counts)
        : decodePpm(dec, fw, dictionary.counts, contexts, prev);
      if (rank >= dictionary.tokens.length) throw new Error("token rank out of range");
      const token = dictionary.tokens[rank];
      if (i > 0) {
        joins[i] = exceptions[vi].has(i)
          ? exceptions[vi].get(i)
          : predictedJoin(toks[i - 1], token, spacing);
      }
      toks.push(token);
      prev = rank;
    }
    verses.push({
      c: refs[vi].c,
      v: refs[vi].v,
      text: renderTokens(toks, spacing, exceptions[vi]),
      tokens: toks,
      joins,
    });
  }

  const canonicalBytes = canonicalBookBytes(usfm, verses);
  if (canonicalBytes.length !== canonicalBytesLen) throw new Error("canonical length mismatch");

  return {
    usfm,
    verses,
    canonicalBytes,
    canonicalHash,
    spacing,
    streamBytes: streamLen,
    exceptionCount,
    totalTokens,
  };
}

export function verifyCanonicalHash(result, hashBytes) {
  return bytesEqual(result.canonicalHash, hashBytes);
}
