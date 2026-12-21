#!/usr/bin/env node
// Sign and verify a CoreBible release with an ECDSA P-256 key.
//
//   node tools/sign_release.mjs --init      # create keys/ (keep the private key safe)
//   node tools/sign_release.mjs             # sign dist/manifest.json -> dist/release.json
//   node tools/sign_release.mjs --verify    # verify the release against the manifest
//
// The signed descriptor binds:
//   manifestRoot  — the whole archive manifest
//   textRoot      — the 66-book Merkle root
//   rendererRoot  — the renderer/codec file hashes in the manifest
//   dictionary / prior / source hashes
// The signature is raw r||s (IEEE P1363), verifiable with WebCrypto.

import {
  createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { sha256Hex } from "./hash.mjs";
import { canonicalJson, utf8 } from "../src/codec/util.mjs";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const init = args.includes("--init");
const verifyOnly = args.includes("--verify");
const distArg = args.find((a) => a.startsWith("--dist="));
const DIST = distArg ? join(ROOT, distArg.slice(7)) : join(ROOT, "dist");
const KEYS = join(ROOT, "keys");
const PRIVATE_KEY = join(KEYS, "corebible.ecdsa.key.pem");
const PUBLIC_KEY = join(KEYS, "corebible.pub.pem");

function fingerprint(spkiDer) {
  return createHash("sha256").update(spkiDer).digest("hex");
}

function rendererRoot(manifest) {
  return sha256Hex(utf8(canonicalJson(manifest.renderer)));
}

function descriptorFor(manifest, keyId) {
  return {
    spec: "corebible/release/1",
    edition: manifest.edition?.name ?? "unknown",
    manifestRoot: manifest.root,
    textRoot: manifest.canonical.textRoot,
    rendererRoot: rendererRoot(manifest),
    dictionary: manifest.dictionary.sha256,
    prior: manifest.prior?.sha256 ?? null,
    source: manifest.source?.sha256 ?? null,
    keyId,
  };
}

function initKeys() {
  if (existsSync(PRIVATE_KEY) && !args.includes("--force")) {
    throw new Error(`private key already exists at ${PRIVATE_KEY}; use --force to replace it`);
  }
  mkdirSync(KEYS, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  writeFileSync(PRIVATE_KEY, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(PUBLIC_KEY, publicKey.export({ type: "spki", format: "pem" }));
  const spki = publicKey.export({ type: "spki", format: "der" });
  console.log(JSON.stringify({
    privateKey: PRIVATE_KEY,
    publicKey: PUBLIC_KEY,
    fingerprint: fingerprint(spki),
    note: "Back up the private key. Never commit keys/. Publish the fingerprint out-of-band.",
  }, null, 2));
}

function main() {
  if (init) return initKeys();

  const manifestPath = join(DIST, "manifest.json");
  if (!existsSync(manifestPath)) throw new Error(`missing ${manifestPath}; run npm run build`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  if (verifyOnly) {
    const releasePath = join(DIST, "release.json");
    if (!existsSync(releasePath)) throw new Error(`missing ${releasePath}; run npm run sign`);
    const release = JSON.parse(readFileSync(releasePath, "utf8"));
    const spki = Buffer.from(release.publicKey, "base64");
    const keyId = fingerprint(spki);
    if (release.descriptor.keyId !== keyId) throw new Error("release keyId fingerprint mismatch");
    if (release.descriptor.manifestRoot !== manifest.root) throw new Error("release manifest root mismatch");
    if (release.descriptor.textRoot !== manifest.canonical.textRoot) throw new Error("release textRoot mismatch");
    if (release.descriptor.rendererRoot !== rendererRoot(manifest)) throw new Error("release rendererRoot mismatch");
    const publicKey = createPublicKey({ key: spki, format: "der", type: "spki" });
    const ok = verify(
      "sha256",
      utf8(canonicalJson(release.descriptor)),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(release.signature, "base64"),
    );
    if (!ok) throw new Error("release signature invalid");
    console.log(JSON.stringify({
      ok: true,
      keyId,
      manifestRoot: manifest.root,
      textRoot: manifest.canonical.textRoot,
      rendererRoot: release.descriptor.rendererRoot,
    }, null, 2));
    return;
  }

  if (!existsSync(PRIVATE_KEY)) throw new Error(`missing ${PRIVATE_KEY}; run node tools/sign_release.mjs --init`);
  const privatePem = readFileSync(PRIVATE_KEY);
  const privateKey = createPrivateKey(privatePem);
  const spki = createPublicKey(privateKey).export({ type: "spki", format: "der" });
  const keyId = fingerprint(spki);
  const descriptor = descriptorFor(manifest, keyId);
  const signature = sign(
    "sha256",
    utf8(canonicalJson(descriptor)),
    { key: privateKey, dsaEncoding: "ieee-p1363" },
  );
  const release = {
    spec: "corebible/release/1",
    algorithm: "ECDSA-P256-SHA256",
    descriptor,
    publicKey: spki.toString("base64"),
    signature: signature.toString("base64"),
  };
  const releaseBytes = utf8(canonicalJson(release));
  mkdirSync(join(DIST, "keys"), { recursive: true });
  writeFileSync(join(DIST, "release.json"), releaseBytes);
  writeFileSync(join(DIST, "keys", "corebible.pub"), spki.toString("base64"));
  const COMMITTED = join(ROOT, "release");
  mkdirSync(COMMITTED, { recursive: true });
  writeFileSync(join(COMMITTED, "release.json"), releaseBytes);
  writeFileSync(join(COMMITTED, "corebible.pub"), spki.toString("base64"));
  const releaseText = [
    "CoreBible signed release",
    "========================",
    `edition:      ${descriptor.edition}`,
    `manifest root:${descriptor.manifestRoot}`,
    `textRoot:     ${descriptor.textRoot}`,
    `rendererRoot: ${descriptor.rendererRoot}`,
    `keyId:        ${keyId}`,
    `algorithm:    ${release.algorithm}`,
    "",
    "The private key is not in this distribution. The keyId is the SHA-256",
    "fingerprint of the public key; publish it out-of-band (DNS, HTTPS,",
    "release notes or a printed seed) so a mirror cannot substitute its own key.",
    "",
  ].join("\n");
  writeFileSync(join(DIST, "release.txt"), releaseText);
  writeFileSync(join(COMMITTED, "release.txt"), releaseText);

  console.log(JSON.stringify({
    release: join(DIST, "release.json"),
    manifestRoot: descriptor.manifestRoot,
    textRoot: descriptor.textRoot,
    rendererRoot: descriptor.rendererRoot,
    keyId,
    signatureBytes: signature.length,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
