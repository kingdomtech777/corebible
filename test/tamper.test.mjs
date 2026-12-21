import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";

import { sha256, sha256Hex } from "../tools/hash.mjs";
import { bytesToHex, canonicalJson } from "../src/codec/util.mjs";
import { decodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { decodePrior } from "../src/codec/prior.mjs";
import { canonicalBookBytes, decodeBook } from "../src/codec/book.mjs";
import { bookLeafHash, manifestPreimage } from "../src/codec/merkle.mjs";
import { parseCanonical } from "../tools/build.mjs";

const DIST = join(process.cwd(), "dist");
const MANIFEST = join(DIST, "manifest.json");
const haveDist = existsSync(MANIFEST);

function load() {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const raw = gunzipSync(readFileSync(join(DIST, "dictionary.cbd.gz")));
  const { tokens, counts } = decodeDictionary(raw);
  const dictionary = prepareDictionary(tokens, counts);
  const priorRaw = gunzipSync(readFileSync(join(DIST, "prior.cbp.gz")));
  const prior = { hash: sha256(priorRaw), maps: decodePrior(priorRaw).maps };
  const entry = manifest.books.find((b) => b.usfm === "GEN");
  const shard = Uint8Array.from(readFileSync(join(DIST, "books", "GEN.cbb")));
  return { manifest, dictionary, prior, entry, shard };
}

test("BSB manifest root is content-addressed", { skip: !haveDist }, () => {
  const { manifest } = load();
  const withoutRoot = { ...manifest };
  delete withoutRoot.root;
  const computed = sha256Hex(manifestPreimage(withoutRoot, canonicalJson));
  assert.equal(computed, manifest.root);
  const mutated = { ...withoutRoot, edition: { ...withoutRoot.edition, name: "changed" } };
  assert.notEqual(sha256Hex(manifestPreimage(mutated, canonicalJson)), manifest.root);
});

test("tampered BSB shard is rejected", { skip: !haveDist }, () => {
  const { dictionary, prior, entry, shard } = load();
  const bad = Uint8Array.from(shard);
  bad[Math.floor(bad.length / 2)] ^= 0x01;
  assert.notEqual(sha256Hex(bad), entry.artifact);
  let rejected = false;
  try {
    const decoded = decodeBook(bad, dictionary, entry.structure, entry.omitted ?? [], prior);
    rejected = bytesToHex(bookLeafHash(entry.usfm, decoded.canonicalBytes, sha256)) !== entry.sha256;
  } catch {
    rejected = true;
  }
  assert.ok(rejected, "tampered BSB shard decoded to a matching leaf");
});

test("truncated BSB shard is rejected", { skip: !haveDist }, () => {
  const { dictionary, prior, entry, shard } = load();
  assert.throws(() => decodeBook(shard.subarray(0, shard.length - 8), dictionary, entry.structure, entry.omitted ?? [], prior));
  assert.throws(() => decodeBook(shard.subarray(0, 40), dictionary, entry.structure, entry.omitted ?? [], prior));
});

test("corrupt BSB dictionary is rejected", { skip: !haveDist }, () => {
  const raw = Uint8Array.from(gunzipSync(readFileSync(join(DIST, "dictionary.cbd.gz"))));
  raw[0] = 0x58;
  assert.throws(() => decodeDictionary(raw));
  const { dictionary, prior, entry, shard } = load();
  const wrong = prepareDictionary(dictionary.tokens.slice(1), dictionary.counts.slice(1));
  assert.throws(() => decodeBook(shard, wrong, entry.structure, entry.omitted ?? [], prior));
});

test("decoded BSB text matches the canonical source", { skip: !haveDist }, () => {
  const { dictionary, prior, entry, shard } = load();
  const decoded = decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior);
  const expected = parseCanonical(join(process.cwd(), "data/build-bsb/canonical.txt")).get("GEN");
  assert.equal(bytesToHex(bookLeafHash("GEN", decoded.canonicalBytes, sha256)), entry.sha256);
  assert.equal(decoded.canonicalBytes.length, canonicalBookBytes("GEN", expected).length);
  assert.match(decoded.verses[0].text, /^In the beginning God created the heavens and the earth\./);
});

test("a book requiring a prior is rejected without it", { skip: !haveDist }, () => {
  const { dictionary, entry, shard } = load();
  assert.throws(
    () => decodeBook(shard, dictionary, entry.structure, entry.omitted ?? []),
    /prior/,
  );
});
