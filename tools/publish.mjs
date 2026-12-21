#!/usr/bin/env node
// Validate and optionally pin every CoreBible artifact.
//
//   node tools/publish.mjs --check   # verify files, print CIDs and pin commands
//   node tools/publish.mjs --pin     # add each file as one raw IPFS block + pin
//
// No network service is contacted. --pin requires a local Kubo/ipfs daemon.
// Remote pinning services (Pinata, Filebase, web3.storage) and Filecoin/Arweave
// deals are operational layers documented in DESIGN.md §11.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative, resolve } from "node:path";

import { sha256Hex } from "./hash.mjs";
import { cidv1Raw, hexToBytes, canonicalJson } from "../src/codec/util.mjs";
import { manifestPreimage } from "../src/codec/merkle.mjs";

const argv = process.argv.slice(2);
const args = new Set(argv);
const distArg = argv.find((a) => a.startsWith("--dist="));
const DIST = distArg ? resolve(process.cwd(), distArg.slice(7)) : join(process.cwd(), "dist");
const DIST_PREFIX = relative(process.cwd(), DIST) || ".";
const pin = args.has("--pin");

function collect() {
  const out = [];
  const add = (p) => { if (existsSync(p)) out.push(p); };
  add(join(DIST, "manifest.json"));
  add(join(DIST, "seed.json"));
  add(join(DIST, "seed.txt"));
  add(join(DIST, "dictionary.cbd.gz"));
  add(join(DIST, "prior.cbp.gz"));
  add(join(DIST, "release.json"));
  add(join(DIST, "release.txt"));
  for (const dir of ["books", "layers", "keys"]) {
    const d = join(DIST, dir);
    if (!existsSync(d)) continue;
    for (const name of readdirSync(d).sort()) add(join(d, name));
  }
  return out;
}

function ipfsAvailable() {
  try {
    execFileSync("ipfs", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function pinBlock(path, cid, size) {
  const args = ["block", "put"];
  if (size > 1024 * 1024) args.push("--allow-big-block");
  args.push("--cid-codec=raw", "--mhtype=sha2-256", path);
  const out = execFileSync("ipfs", args, { encoding: "utf8" }).trim();
  if (out !== cid) {
    throw new Error(`IPFS returned ${out}, expected ${cid} (is the daemon using sha2-256 raw blocks?)`);
  }
  execFileSync("ipfs", ["pin", "add", cid], { stdio: "ignore" });
}

function main() {
  const manifestPath = join(DIST, "manifest.json");
  if (!existsSync(manifestPath)) throw new Error("dist/manifest.json missing; run npm run build");
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const withoutRoot = { ...manifest };
  delete withoutRoot.root;
  const computedRoot = sha256Hex(manifestPreimage(withoutRoot, canonicalJson));
  if (computedRoot !== manifest.root) throw new Error("manifest root does not verify");

  const expected = new Map();
  expected.set(relative(DIST, manifestPath), sha256Hex(manifestBytes));
  expected.set("dictionary.cbd.gz", manifest.dictionary.artifact);
  if (manifest.prior) expected.set("prior.cbp.gz", manifest.prior.artifact);
  for (const book of manifest.books) {
    if (book.artifact) expected.set(`books/${book.usfm}.cbb`, book.artifact);
  }
  for (const [usfm, layer] of Object.entries(manifest.layers ?? {})) {
    const rel = usfm === "lexicon"
      ? "layers/lexicon.json.gz"
      : `layers/${usfm}.annotations.json.gz`;
    expected.set(rel, layer.artifact);
  }

  const haveIpfs = ipfsAvailable();
  const artifacts = [];
  for (const path of collect()) {
    const bytes = readFileSync(path);
    const sha = sha256Hex(bytes);
    const cid = cidv1Raw(hexToBytes(sha));
    const rel = relative(DIST, path);
    if (expected.has(rel) && expected.get(rel) !== sha) {
      throw new Error(`${rel}: sha256 ${sha} does not match manifest ${expected.get(rel)}`);
    }
    let pinned = false;
    if (pin) {
      if (!haveIpfs) throw new Error("--pin requested but `ipfs` is not available");
      pinBlock(path, cid, bytes.length);
      pinned = true;
    }
    artifacts.push({
      path: rel,
      bytes: bytes.length,
      sha256: sha,
      cid,
      pinned,
      command: pinned ? null : `ipfs block put${bytes.length > 1024 * 1024 ? " --allow-big-block" : ""} --cid-codec=raw --mhtype=sha2-256 ${DIST_PREFIX}/${rel} && ipfs pin add ${cid}`,
    });
  }

  const report = {
    spec: "corebible/pin-report/1",
    manifestRoot: manifest.root,
    textRoot: manifest.canonical.textRoot,
    ipfsAvailable: haveIpfs,
    pinRequested: pin,
    note: "Content addressing proves integrity, not persistence. Pin on multiple independent providers, keep at least one HTTP/git mirror, and re-run this check periodically.",
    artifacts,
  };
  const outPath = join(DIST, "pin-report.json");
  writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({
    manifestRoot: report.manifestRoot,
    textRoot: report.textRoot,
    ipfsAvailable: haveIpfs,
    pinRequested: pin,
    artifacts: artifacts.length,
    bytes: artifacts.reduce((a, b) => a + b.bytes, 0),
    report: relative(process.cwd(), outPath),
  }, null, 2));
  if (!pin) {
    console.log("\nPin commands (one line per artifact):");
    for (const a of artifacts) console.log(`  ${a.command}`);
  }
}

main();
