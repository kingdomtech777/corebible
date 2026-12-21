import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createPublicKey, verify } from "node:crypto";
import { join } from "node:path";

import { sha256Hex } from "../tools/hash.mjs";
import { canonicalJson, utf8 } from "../src/codec/util.mjs";

const DIST = join(process.cwd(), "dist");
const HAVE = existsSync(join(DIST, "release.json")) && existsSync(join(DIST, "manifest.json"));

function load() {
  const manifest = JSON.parse(readFileSync(join(DIST, "manifest.json"), "utf8"));
  const release = JSON.parse(readFileSync(join(DIST, "release.json"), "utf8"));
  const spki = Buffer.from(release.publicKey, "base64");
  const key = createPublicKey({ key: spki, format: "der", type: "spki" });
  return { manifest, release, spki, key };
}

test("release signature binds manifest, text and renderer roots", { skip: !HAVE }, () => {
  const { manifest, release, spki, key } = load();
  assert.equal(release.spec, "corebible/release/1");
  assert.equal(release.algorithm, "ECDSA-P256-SHA256");
  assert.equal(release.descriptor.manifestRoot, manifest.root);
  assert.equal(release.descriptor.textRoot, manifest.canonical.textRoot);
  assert.equal(
    release.descriptor.rendererRoot,
    sha256Hex(utf8(canonicalJson(manifest.renderer))),
  );
  assert.equal(release.descriptor.keyId, sha256Hex(spki));
  const ok = verify(
    "sha256",
    utf8(canonicalJson(release.descriptor)),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(release.signature, "base64"),
  );
  assert.ok(ok);
});

test("tampered release descriptor fails verification", { skip: !HAVE }, () => {
  const { release, key } = load();
  const bad = { ...release.descriptor, textRoot: "0".repeat(64) };
  const ok = verify(
    "sha256",
    utf8(canonicalJson(bad)),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(release.signature, "base64"),
  );
  assert.equal(ok, false);
});
