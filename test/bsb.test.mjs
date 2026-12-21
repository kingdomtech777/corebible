import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";

import { sha256, sha256Hex } from "../tools/hash.mjs";
import { parseCanonical } from "../tools/build.mjs";
import { decodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { decodePrior } from "../src/codec/prior.mjs";
import { canonicalBookBytes, decodeBook } from "../src/codec/book.mjs";
import { bookLeafHash } from "../src/codec/merkle.mjs";
import { bytesEqual, bytesToHex } from "../src/codec/util.mjs";

const SRC = join(process.cwd(), "data/build-bsb");
const DIST = join(process.cwd(), "dist");
const MANIFEST = join(DIST, "manifest.json");
const haveDist = existsSync(MANIFEST);

test("BSB core edition decodes, hashes and matches its canonical text", { skip: !haveDist }, () => {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  assert.equal(manifest.edition.license, "CC0 1.0 / public domain");
  assert.equal(manifest.publishedBooks.length, 66);
  assert.equal(manifest.canonical.verses, 31086);
  assert.equal(manifest.canonical.omittedVerses, 16);

  const dictRaw = gunzipSync(readFileSync(join(DIST, "dictionary.cbd.gz")));
  assert.equal(sha256Hex(dictRaw), manifest.dictionary.sha256);
  const { tokens, counts } = decodeDictionary(dictRaw);
  const dictionary = prepareDictionary(tokens, counts);
  const priorRaw = gunzipSync(readFileSync(join(DIST, "prior.cbp.gz")));
  assert.equal(sha256Hex(priorRaw), manifest.prior.sha256);
  const prior = { hash: sha256(priorRaw), maps: decodePrior(priorRaw).maps };
  assert.equal(prior.maps.size, manifest.prior.contexts);
  const source = parseCanonical(join(SRC, "canonical.txt"));

  for (const usfm of ["GEN", "JON", "MAT"]) {
    const entry = manifest.books.find((b) => b.usfm === usfm);
    const shard = readFileSync(join(DIST, "books", `${usfm}.cbb`));
    assert.equal(sha256Hex(shard), entry.artifact);
    const decoded = decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior);
    const expected = canonicalBookBytes(usfm, source.get(usfm));
    assert.ok(bytesEqual(decoded.canonicalBytes, expected), `${usfm} canonical bytes`);
    assert.equal(bytesToHex(bookLeafHash(usfm, decoded.canonicalBytes, sha256)), entry.sha256);
  }

  const jonahEntry = manifest.books.find((b) => b.usfm === "JON");
  const jonah = decodeBook(
    readFileSync(join(DIST, "books", "JON.cbb")),
    dictionary, jonahEntry.structure, jonahEntry.omitted ?? [], prior,
  );
  assert.equal(jonah.verses.length, 48);
  assert.match(jonah.verses[0].text, /^Now the word of the LORD came to Jonah son of Amittai/);

  const matthew = manifest.books.find((b) => b.usfm === "MAT");
  const mat = decodeBook(
    readFileSync(join(DIST, "books", "MAT.cbb")),
    dictionary, matthew.structure, matthew.omitted ?? [], prior,
  );
  assert.ok(!mat.verses.some((v) => v.c === 17 && v.v === 21));
  assert.ok(mat.verses.some((v) => v.c === 17 && v.v === 22));
});

test("BSB core lexicon contains the Hebrew entry used by Jonah", { skip: !haveDist }, () => {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const layer = manifest.layers.lexicon;
  const packed = readFileSync(join(DIST, "layers", "lexicon.json.gz"));
  assert.equal(sha256Hex(packed), layer.artifact);
  const lexicon = JSON.parse(gunzipSync(packed).toString("utf8"));
  assert.equal(Object.keys(lexicon.entries).length, layer.entries);
  assert.equal(lexicon.entries.H1697.gloss, "word");
  assert.equal(lexicon.entries.H1697.source, "Open Scriptures HebrewStrong");
});
