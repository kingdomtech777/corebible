// Shared, dependency-free utilities for CoreBible codecs (Node + browser).

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function utf8(s) {
  return encoder.encode(s);
}

export function fromUtf8(bytes) {
  return decoder.decode(bytes);
}

export function concatBytes(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function bytesToHex(bytes) {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function hexToBytes(hex) {
  if (hex.length % 2 !== 0) throw new Error("bad hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(v)) throw new Error("bad hex");
    out[i] = v;
  }
  return out;
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Compare strings by their UTF-8 bytes, for deterministic dictionary order.
export function compareUtf8(a, b) {
  const ab = utf8(a);
  const bb = utf8(b);
  const n = Math.min(ab.length, bb.length);
  for (let i = 0; i < n; i++) {
    if (ab[i] !== bb[i]) return ab[i] - bb[i];
  }
  return ab.length - bb.length;
}

// Same rule as tools/extract_osis.py. En/em dashes join compounds, and the Æ
// ligature is a letter.
export const TOKEN_RE =
  /[A-Za-z\u00C6\u00E6]+(?:['\u2019\-\u2013\u2014][A-Za-z\u00C6\u00E6]+)*|\d{1,3}(?:,\d{3})+|\d+|[^\sA-Za-z0-9]/g;

export function tokenizeVerse(text) {
  const out = [];
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    out.push({ t: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// Deterministic spacing rules per edition. CB-TEXT/1 stores single spaces; the
// only places without a space are before closing punctuation and after opening
// punctuation. BSB writes spaced em dashes, so its profile leaves the em dash
// outside the "no space before" set.
const BASE_NO_SPACE_BEFORE = [
  ".", ",", ";", ":", "!", "?", ")", "]", "}", "\u2019", "\u201d",
];
const NO_SPACE_AFTER = new Set(["(", "[", "{", "\u2018", "\u201c"]);

export const SPACING_IDS = { "kjv/1": 1, "bsb/1": 2 };
export const SPACING_NAMES = { 1: "kjv/1", 2: "bsb/1" };

const SPACING = {
  "kjv/1": new Set([...BASE_NO_SPACE_BEFORE, "\u2014"]),
  "bsb/1": new Set(BASE_NO_SPACE_BEFORE),
};

export function predictedJoin(prev, token, profile = "kjv/1") {
  const noBefore = SPACING[profile] ?? SPACING["kjv/1"];
  if (noBefore.has(token)) return 0;
  if (NO_SPACE_AFTER.has(prev)) return 0;
  return 1;
}

export function renderTokens(tokens, profile = "kjv/1", overrides = null) {
  if (tokens.length === 0) return "";
  let out = tokens[0];
  for (let i = 1; i < tokens.length; i++) {
    const join = overrides?.has(i)
      ? overrides.get(i)
      : predictedJoin(tokens[i - 1], tokens[i], profile);
    out += (join ? " " : "") + tokens[i];
  }
  return out;
}

// Actual space-before bits from the canonical text, used to record exceptions
// to the deterministic spacing profile.
export function joinsFromText(text, tokens) {
  const joins = new Uint8Array(tokens.length);
  for (let i = 1; i < tokens.length; i++) {
    const s = tokens[i].start;
    joins[i] = s > 0 && text.charCodeAt(s - 1) === 32 ? 1 : 0;
  }
  return joins;
}

export class ByteWriter {
  constructor() {
    this.out = [];
  }
  u8(v) {
    this.out.push(v & 0xff);
  }
  raw(bytes) {
    for (const b of bytes) this.out.push(b);
  }
  varint(v) {
    if (!Number.isInteger(v) || v < 0) throw new Error("bad varint");
    while (v >= 0x80) {
      this.out.push((v & 0x7f) | 0x80);
      v = Math.floor(v / 128);
    }
    this.out.push(v);
  }
  finish() {
    return Uint8Array.from(this.out);
  }
}

export class ByteReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
  }
  ensure(n) {
    if (this.pos + n > this.bytes.length) throw new Error("truncated data");
  }
  u8() {
    this.ensure(1);
    return this.bytes[this.pos++];
  }
  raw(n) {
    this.ensure(n);
    const out = this.bytes.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  varint() {
    let v = 0;
    let shift = 0;
    while (true) {
      const b = this.u8();
      v += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return v;
      shift += 7;
      if (shift > 53) throw new Error("varint too large");
    }
  }
  remaining() {
    return this.bytes.length - this.pos;
  }
}

export function canonicalJson(value) {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "string") return JSON.stringify(value);
  if (t === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite number");
    return JSON.stringify(value);
  }
  if (t === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (t === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  }
  throw new TypeError("unsupported JSON value");
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

export function base32(bytes) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

// CIDv1 with the raw (0x55) codec and sha2-256 (0x12) multihash. Because each
// shard is published as one raw block, the CID is a direct encoding of the
// artifact SHA-256 and does not depend on UnixFS chunking.
export function cidv1Raw(sha256Bytes) {
  if (sha256Bytes.length !== 32) throw new Error("sha256 must be 32 bytes");
  const bytes = new Uint8Array(2 + 2 + 32);
  bytes[0] = 0x01;
  bytes[1] = 0x55;
  bytes[2] = 0x12;
  bytes[3] = 0x20;
  bytes.set(sha256Bytes, 4);
  return "b" + base32(bytes);
}
