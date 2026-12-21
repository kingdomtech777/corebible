// CB-PRIOR/1: a compact shared order-1 prior for the book codec.
//
// The prior stores, for the most frequent contexts, their top successor token
// ranks. Each book starts with these counts (weights K, K-1, …) and then adapts
// independently. This recovers part of the per-book cold-start cost while
// keeping every book shard independently decodable.

import { ByteReader, ByteWriter, bytesEqual, utf8, tokenizeVerse } from "./util.mjs";

const MAGIC = "CBP1";

export function encodePrior({ entries, maxSuccessors }) {
  const w = new ByteWriter();
  w.raw(utf8(MAGIC));
  w.varint(maxSuccessors);
  w.varint(entries.length);
  for (const entry of entries) {
    w.varint(entry.context);
    w.varint(entry.successors.length);
    for (const successor of entry.successors) w.varint(successor);
  }
  return w.finish();
}

export function decodePrior(bytes) {
  const r = new ByteReader(bytes);
  if (new TextDecoder().decode(r.raw(4)) !== MAGIC) throw new Error("bad prior magic");
  const maxSuccessors = r.varint();
  if (maxSuccessors < 1 || maxSuccessors > 64) throw new Error("bad prior maxSuccessors");
  const count = r.varint();
  if (count < 1 || count > 1 << 20) throw new Error("bad prior count");
  const maps = new Map();
  let successorCount = 0;
  for (let i = 0; i < count; i++) {
    const context = r.varint();
    const n = r.varint();
    if (n < 1 || n > maxSuccessors) throw new Error("bad prior entry");
    const d = new Map();
    for (let j = 0; j < n; j++) {
      d.set(r.varint(), maxSuccessors - j);
    }
    maps.set(context, d);
    successorCount += n;
  }
  if (r.remaining() !== 0) throw new Error("trailing prior bytes");
  return { maps, maxSuccessors, contextCount: count, successorCount };
}

export function clonePriorMaps(maps) {
  const out = new Map();
  for (const [context, successors] of maps) out.set(context, new Map(successors));
  return out;
}

// Build-time helper: count within-book bigrams and select the top contexts and
// their top successors. Book boundaries reset the context, matching the codec.
export function buildPrior(books, dictionary, { contexts = 2048, successors = 4 } = {}) {
  const rank = new Map(dictionary.tokens.map((t, i) => [t, i]));
  const counts = new Map();
  for (const verses of books.values()) {
    let prev = null;
    for (const verse of verses) {
      for (const { t } of tokenizeVerse(verse.text)) {
        const r = rank.get(t);
        if (prev !== null) {
          let d = counts.get(prev);
          if (!d) { d = new Map(); counts.set(prev, d); }
          d.set(r, (d.get(r) ?? 0) + 1);
        }
        prev = r;
      }
    }
  }
  const byFrequency = [...counts].map(([context, d]) => {
    let total = 0;
    for (const c of d.values()) total += c;
    return { context, total };
  }).sort((a, b) => b.total - a.total || a.context - b.context);

  const entries = [];
  for (const { context } of byFrequency.slice(0, contexts)) {
    const top = [...counts.get(context)]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, successors)
      .map(([s]) => s);
    entries.push({ context, successors: top });
  }
  return {
    entries,
    maxSuccessors: successors,
    contextCount: entries.length,
    successorCount: entries.reduce((a, e) => a + e.successors.length, 0),
  };
}

export function priorHashEquals(a, b) {
  return bytesEqual(a, b);
}
