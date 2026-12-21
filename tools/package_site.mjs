#!/usr/bin/env node
// Build a self-contained static site: renderer + codec + BSB data.
// Serve the directory over HTTP, or add it to IPFS with:
//   ipfs add -r --cid-version=1 site

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { canonicalJson, utf8 } from "../src/codec/util.mjs";

const ROOT = process.cwd();
const DIST = join(ROOT, "dist");
const SITE = join(ROOT, "site");

function copyData(name) {
  cpSync(join(DIST, name), join(SITE, name), { recursive: true });
}

function totalSize(dir) {
  let bytes = 0;
  let files = 0;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      const nested = totalSize(path);
      bytes += nested.bytes;
      files += nested.files;
    } else {
      bytes += st.size;
      files++;
    }
  }
  return { bytes, files };
}

function main() {
  rmSync(SITE, { recursive: true, force: true });
  mkdirSync(join(SITE, "src/renderer"), { recursive: true });
  mkdirSync(join(SITE, "src/codec"), { recursive: true });

  // If this checkout has a committed signed release but no local signature,
  // stage it so the packaged site remains verifiably signed.
  const committed = join(ROOT, "release");
  if (!existsSync(join(DIST, "release.json")) && existsSync(join(committed, "release.json"))) {
    cpSync(join(committed, "release.json"), join(DIST, "release.json"));
    if (existsSync(join(committed, "release.txt"))) cpSync(join(committed, "release.txt"), join(DIST, "release.txt"));
    if (existsSync(join(committed, "corebible.pub"))) {
      mkdirSync(join(DIST, "keys"), { recursive: true });
      cpSync(join(committed, "corebible.pub"), join(DIST, "keys", "corebible.pub"));
    }
  }

  cpSync(join(ROOT, "src/codec"), join(SITE, "src/codec"), { recursive: true });
  cpSync(join(ROOT, "src/renderer/app.mjs"), join(SITE, "src/renderer/app.mjs"));
  cpSync(join(ROOT, "src/renderer/style.css"), join(SITE, "src/renderer/style.css"));

  let html = readFileSync(join(ROOT, "src/renderer/index.html"), "utf8");
  html = html.replace('href="./style.css"', 'href="./src/renderer/style.css"');
  html = html.replace('src="./app.mjs"', 'src="./src/renderer/app.mjs"');
  html = html.replace(
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n  <meta name="corebible-base" content=".">',
  );
  writeFileSync(join(SITE, "index.html"), html);

  for (const name of [
    "manifest.json", "seed.json", "seed.txt", "dictionary.cbd.gz", "prior.cbp.gz",
    "release.json", "release.txt", "keys",
    "build-report.json", "books", "layers",
  ]) {
    copyData(name);
  }

  // The site's data lives at its root, so the edition path is ".".
  writeFileSync(join(SITE, "editions.json"), utf8(canonicalJson({
    editions: [{ id: "bsb", label: "Berean Standard Bible", path: "." }],
  })));

  writeFileSync(join(SITE, "README.txt"), [
    "CoreBible static site",
    "====================",
    "",
    "This directory is self-contained: renderer, codec, manifest, dictionary, shared prior,",
    "66 book shards, 66 annotation layers, and the lexicon layer.",
    "",
    "View it with any static HTTP server, for example:",
    "  python3 -m http.server 8080",
    "  # then open http://localhost:8080/",
    "",
    "Add the whole site to IPFS as a directory:",
    "  ipfs add -r --cid-version=1 .",
    "  # open https://<gateway>/ipfs/<directory CID>/",
    "",
    "The renderer verifies the manifest, dictionary, each book shard, its",
    "annotation layer and the lexicon before displaying anything.",
    "",
  ].join("\n"));

  const size = totalSize(SITE);
  console.log(JSON.stringify({
    site: relative(ROOT, SITE),
    files: size.files,
    bytes: size.bytes,
    next: "serve site/ over HTTP, or run: ipfs add -r --cid-version=1 site",
  }, null, 2));
}

main();
