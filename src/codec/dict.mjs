// CB-DICT/1: the shared token dictionary and corpus frequencies.
//
//   "CBD1" | count | { length, UTF-8 bytes, frequency } * count
//
// Entries are ordered by descending corpus frequency, with a UTF-8 byte-order
// tie-break, so rank 0 is the most common token. The frequencies build the
// corpus-wide prior used by every book codec, so a short book starts at
// corpus entropy instead of learning from scratch.

import { ByteReader, ByteWriter, utf8 } from "./util.mjs";

const MAGIC = "CBD1";

export function encodeDictionary(tokens, counts) {
  if (tokens.length !== counts.length) throw new Error("token/count length mismatch");
  const w = new ByteWriter();
  w.raw(utf8(MAGIC));
  w.varint(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const b = utf8(tokens[i]);
    w.varint(b.length);
    w.raw(b);
    w.varint(counts[i]);
  }
  return w.finish();
}

export function decodeDictionary(bytes) {
  const r = new ByteReader(bytes);
  const magic = new TextDecoder().decode(r.raw(4));
  if (magic !== MAGIC) throw new Error("bad dictionary magic");
  const count = r.varint();
  if (count < 1 || count > 2 ** 24) throw new Error("bad dictionary count");
  const tokens = new Array(count);
  const counts = new Array(count);
  for (let i = 0; i < count; i++) {
    const n = r.varint();
    if (n < 1 || n > 4096) throw new Error("bad token length");
    tokens[i] = new TextDecoder().decode(r.raw(n));
    counts[i] = r.varint();
    if (counts[i] < 1) throw new Error("bad token frequency");
  }
  if (r.remaining() !== 0) throw new Error("trailing dictionary bytes");
  return { tokens, counts };
}

export function prepareDictionary(tokens, counts) {
  let total = 0;
  for (const c of counts) total += c;
  return { tokens, counts, total };
}

export function dictionaryMap(tokens) {
  const m = new Map();
  for (let i = 0; i < tokens.length; i++) {
    if (m.has(tokens[i])) throw new Error(`duplicate dictionary token: ${tokens[i]}`);
    m.set(tokens[i], i);
  }
  return m;
}
