#!/usr/bin/env node
// Independent verifier for a CoreBible distribution.
//
// Checks the manifest root, dictionary artifact and plaintext, every published
// book shard, the decoded canonical bytes against the book leaf hash, the full
// textRoot over all 66 books, and annotation layers.

import { existsSync, readFileSync } from "node:fs";
import { createPublicKey, verify as verifySignature } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { join, resolve } from "node:path";

import { sha256, sha256Hex } from "./hash.mjs";
import { canonicalJson, bytesEqual, bytesToHex, utf8 } from "../src/codec/util.mjs";
import { canonicalBookBytes, decodeBook } from "../src/codec/book.mjs";
import { decodeDictionary, prepareDictionary } from "../src/codec/dict.mjs";
import { decodePrior } from "../src/codec/prior.mjs";
import { bookLeafHash, merkleRoot, manifestPreimage } from "../src/codec/merkle.mjs";
import { parseCanonical } from "./build.mjs";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const DIST = args[0] ? resolve(ROOT, args[0]) : join(ROOT, "dist");
const CANONICAL = args[1] ? resolve(ROOT, args[1]) : join(ROOT, "data/build-bsb/canonical.txt");

let checked = 0;
function check(cond, message) {
  checked++;
  if (!cond) throw new Error(message);
}

function readManifest() {
  const bytes = readFileSync(join(DIST, "manifest.json"));
  const manifest = JSON.parse(bytes.toString("utf8"));
  const withoutRoot = { ...manifest };
  delete withoutRoot.root;
  const computed = sha256Hex(manifestPreimage(withoutRoot, canonicalJson));
  check(computed === manifest.root, `manifest root mismatch: ${computed} != ${manifest.root}`);
  return { manifest, bytes };
}

function readDictionary(manifest) {
  const artifact = readFileSync(join(DIST, "dictionary.cbd.gz"));
  check(sha256Hex(artifact) === manifest.dictionary.artifact, "dictionary artifact hash mismatch");
  const raw = gunzipSync(artifact);
  check(sha256Hex(raw) === manifest.dictionary.sha256, "dictionary plaintext hash mismatch");
  const { tokens, counts } = decodeDictionary(raw);
  check(tokens.length === manifest.dictionary.count, "dictionary count mismatch");
  return prepareDictionary(tokens, counts);
}

function readRelease(manifest) {
  const path = join(DIST, "release.json");
  if (!existsSync(path)) return null;
  const release = JSON.parse(readFileSync(path, "utf8"));
  check(release.spec === "corebible/release/1", "release spec mismatch");
  check(release.algorithm === "ECDSA-P256-SHA256", "release algorithm mismatch");
  const d = release.descriptor;
  check(d.manifestRoot === manifest.root, "release manifest root mismatch");
  check(d.textRoot === manifest.canonical.textRoot, "release textRoot mismatch");
  check(d.rendererRoot === sha256Hex(utf8(canonicalJson(manifest.renderer))), "release renderer root mismatch");
  const spki = Buffer.from(release.publicKey, "base64");
  const keyId = sha256Hex(spki);
  check(d.keyId === keyId, "release key fingerprint mismatch");
  const publicKey = createPublicKey({ key: spki, format: "der", type: "spki" });
  const ok = verifySignature(
    "sha256",
    utf8(canonicalJson(d)),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(release.signature, "base64"),
  );
  check(ok, "release signature invalid");
  return { release, keyId };
}

function readPrior(manifest) {
  if (!manifest.prior) return null;
  const packed = readFileSync(join(DIST, "prior.cbp.gz"));
  check(sha256Hex(packed) === manifest.prior.artifact, "prior artifact hash mismatch");
  const raw = gunzipSync(packed);
  check(sha256Hex(raw) === manifest.prior.sha256, "prior plaintext hash mismatch");
  const parsed = decodePrior(raw);
  check(parsed.maps.size === manifest.prior.contexts, "prior context count mismatch");
  return { hash: sha256(raw), maps: parsed.maps };
}

function verifyLayers(manifest) {
  for (const [usfm, layer] of Object.entries(manifest.layers ?? {})) {
    const lexicon = usfm === "lexicon";
    const path = join(DIST, "layers", lexicon ? "lexicon.json.gz" : `${usfm}.annotations.json.gz`);
    const artifact = readFileSync(path);
    check(sha256Hex(artifact) === layer.artifact, `${usfm}: layer artifact hash mismatch`);
    const raw = gunzipSync(artifact);
    check(sha256Hex(raw) === layer.sha256, `${usfm}: layer plaintext hash mismatch`);
    const parsed = JSON.parse(raw.toString("utf8"));
    if (lexicon) {
      check(Object.keys(parsed.entries).length === layer.entries, "lexicon entry count mismatch");
      check(layer.license === "CC BY 4.0", "lexicon layer license mismatch");
      const sourceLicenses = Object.values(parsed.sources ?? {}).map((s) => s.license);
      check(sourceLicenses.length > 0 && sourceLicenses.every((l) => l === "CC BY 4.0"),
        "lexicon source licence mismatch");
    } else {
      check(parsed.usfm === usfm, `${usfm}: annotation book mismatch`);
      check(parsed.records.length === layer.records, `${usfm}: annotation record count mismatch`);
    }
  }
}

function verifyBooks(manifest, dictionary, books, prior) {
  for (const entry of manifest.books) {
    if (!manifest.publishedBooks.includes(entry.usfm)) continue;
    const shardPath = join(DIST, "books", `${entry.usfm}.cbb`);
    const shard = readFileSync(shardPath);
    check(sha256Hex(shard) === entry.artifact, `${entry.usfm}: shard artifact hash mismatch`);
    const decoded = decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior);
    const leaf = bookLeafHash(entry.usfm, decoded.canonicalBytes, sha256);
    check(bytesToHex(leaf) === entry.sha256, `${entry.usfm}: decoded leaf hash mismatch`);
    check(bytesToHex(decoded.canonicalHash) === entry.sha256, `${entry.usfm}: header leaf hash mismatch`);
    if (books) {
      const expected = canonicalBookBytes(entry.usfm, books.get(entry.usfm));
      check(bytesEqual(decoded.canonicalBytes, expected), `${entry.usfm}: canonical bytes differ from source`);
    }
  }
}

function verifyTextRoot(manifest, books) {
  const leaves = manifest.books.map((entry) =>
    bookLeafHash(entry.usfm, canonicalBookBytes(entry.usfm, books.get(entry.usfm)), sha256));
  const root = merkleRoot(leaves, sha256);
  check(bytesToHex(root) === manifest.canonical.textRoot, "textRoot mismatch");
}

function tamperTest(manifest, dictionary, prior) {
  const entry = manifest.books.find((b) => manifest.publishedBooks.includes(b.usfm));
  if (!entry) throw new Error("no published book to tamper with");
  const shard = Uint8Array.from(readFileSync(join(DIST, "books", `${entry.usfm}.cbb`)));
  // The final bytes are range-coder flush padding and may not be consumed;
  // flip a byte in the middle of the stream instead.
  shard[Math.floor(shard.length / 2)] ^= 0x01;
  check(sha256Hex(shard) !== entry.artifact, "tampered shard still matches artifact hash");
  let rejected = false;
  try {
    const decoded = decodeBook(shard, dictionary, entry.structure, entry.omitted ?? [], prior);
    const leaf = bookLeafHash(entry.usfm, decoded.canonicalBytes, sha256);
    rejected = bytesToHex(leaf) !== entry.sha256;
  } catch {
    rejected = true;
  }
  check(rejected, "tampered shard was accepted");
}

function main() {
  const { manifest, bytes } = readManifest();
  const dictionary = readDictionary(manifest);
  const prior = readPrior(manifest);
  const release = readRelease(manifest);
  verifyLayers(manifest);
  const books = existsSync(CANONICAL) ? parseCanonical(CANONICAL) : null;
  if (!books) console.log("note: canonical source not present; skipped source diff and textRoot recomputation");
  verifyBooks(manifest, dictionary, books, prior);
  if (books) verifyTextRoot(manifest, books);
  tamperTest(manifest, dictionary, prior);
  console.log(`OK: ${checked} checks; manifest ${bytes.length} B, dictionary ${manifest.dictionary.artifactBytes} B, ${manifest.publishedBooks.length} books, textRoot ${manifest.canonical.textRoot}${release ? `, signed by ${release.keyId.slice(0, 16)}…` : ", unsigned"}`);
}

try {
  main();
} catch (err) {
  console.error(`VERIFY FAILED: ${err.message}`);
  process.exit(1);
}
