import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";

import { sha256Hex } from "../tools/hash.mjs";

const DIST = join(process.cwd(), "dist");
const MANIFEST = join(DIST, "manifest.json");
const haveDist = existsSync(MANIFEST);

test("BSB lexicon layer verifies and contains Greek and Hebrew entries", { skip: !haveDist }, () => {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  const layer = manifest.layers?.lexicon;
  assert.ok(layer, "manifest has no lexicon layer");
  assert.equal(layer.license, "CC BY 4.0");
  assert.ok(layer.attribution.includes("STEPBible"));
  assert.ok(layer.attribution.includes("Open Scriptures"));
  const packed = readFileSync(join(DIST, "layers", "lexicon.json.gz"));
  assert.equal(sha256Hex(packed), layer.artifact);
  const raw = gunzipSync(packed);
  assert.equal(sha256Hex(raw), layer.sha256);
  const lexicon = JSON.parse(raw.toString("utf8"));
  assert.equal(Object.keys(lexicon.entries).length, layer.entries);
  assert.equal(lexicon.entries.G3972.gloss, "Paul");
  assert.equal(lexicon.entries.G3972.source, "STEPBible TBESG");
  assert.match(lexicon.entries.G3972.lemma, /Παῦλος/);
  assert.match(lexicon.entries.G3588.definition, /article/);
  assert.equal(lexicon.entries.H1697.gloss, "word");
  assert.equal(lexicon.entries.H1697.source, "Open Scriptures HebrewStrong");
  assert.match(lexicon.entries.H7225.definition, /first/);
});
