# Offline rebuild of CoreBible v1.0.1

CoreBible is designed so the archive can be verified and rebuilt without
trusting, or even reaching, the original source hosts. This document explains
the offline rebuild path using the published source bundle.

## Why this exists

The live archive is self-contained for reading and verification: the 66 book
shards contain the full canonical text, and `textRoot` commits to it. But a
fresh build also needs the original pinned inputs. `corebible-sources-v1.0.1.zip`
preserves exactly those bytes so a future build does not depend on the BSB,
STEPBible or Open Scriptures servers still being online or unchanged.

The build itself remains pinned and fail-closed: `tools/fetch_source.py` checks
each download's size and SHA-256, so a changed upstream file causes the build to
stop rather than silently produce a different Bible.

## What the bundle contains

- `source/BSB_strongs_usj.zip` — BSB 5.24, CC0.
- `source/tbesg.txt` — STEPBible TBESG Greek lexicon, CC BY 4.0.
- `source/hebrewstrong.xml` — Open Scriptures HebrewStrong, CC BY 4.0.
- `derived/canonical.txt`, `annotations.jsonl`, `books.json`, `lexicon.json`,
  `extract-report.json` — the tagged build's extraction outputs, for direct audit.
- `SOURCES.md`, `bundle.json` — provenance, hashes, licences and roots.
- `SHA256SUMS` — checksums for the whole bundle.

The bundle is about 10.8 MB. The private signing key is not included and cannot
be recovered from it.

## Rebuild

Requirements: Node.js 20+, Python 3.12+, `unzip`, and no network access.

```bash
# 1. Get the exact release code.
git clone https://github.com/kingdomtech777/corebible.git
cd corebible
git checkout v1.0.1

# 2. Download and unpack the source bundle next to the checkout.
#    From the GitHub release v1.0.1 assets:
curl -LO https://github.com/kingdomtech777/corebible/releases/download/v1.0.1/corebible-sources-v1.0.1.zip
unzip corebible-sources-v1.0.1.zip

# 3. Put the raw inputs at the paths the build expects.
mkdir -p data/source/bsb
cp corebible-sources-v1.0.1/source/BSB_strongs_usj.zip data/source/bsb/
cp corebible-sources-v1.0.1/source/tbesg.txt data/source/
cp corebible-sources-v1.0.1/source/hebrewstrong.xml data/source/

# 4. Extract, build, package and verify.
npm run extract
npm run lexicon
npm run build
npm run package:site
npm run verify
```

A fresh rebuild has no `dist/release.json`, so `npm run verify` ends with
`unsigned`. That is expected: the data is still fully verified. If you also copy
the published `release.json` into `dist/`, `npm run verify:release` checks the
signature against your rebuilt manifest.

## Confirm the rebuild matches the release

```bash
node -e 'const fs=require("fs"); const m=JSON.parse(fs.readFileSync("dist/manifest.json","utf8")); console.log("manifestRoot", m.root); console.log("textRoot", m.canonical.textRoot);'
```

Expected for v1.0.1:

```
manifestRoot  f55bc70bb7164e9402beaedcb8041fd08132b377e3caa9fa085a52a8ce0261e3
textRoot      d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
```

The `textRoot` is codec-independent and is the strongest identity check. The
`manifestRoot` covers the renderer hashes too, so it matches when rebuilding
from the `v1.0.1` tag.

Audit the bundled derived files directly:

```bash
cd corebible-sources-v1.0.1
sha256sum -c SHA256SUMS
```

Or compare your rebuild with them:

```bash
cmp derived/canonical.txt ../corebible/data/build-bsb/canonical.txt
cmp derived/annotations.jsonl ../corebible/data/build-bsb/annotations.jsonl
cmp derived/lexicon.json ../corebible/data/build-bsb/lexicon.json
```

## Rebuilding the bundle

The bundle is produced from a completed build. The packaging tool landed just
after the `v1.0.1` tag, so use `main` (or any commit after `aca88b5`) for this
step; the offline rebuild above still uses the `v1.0.1` tag.

```bash
git checkout main
npm run fetch:bsb
npm run extract
npm run lexicon
npm run build
npm run sign
npm run package:sources
```

`npm run package:sources` verifies every pinned source hash, writes
`corebible-sources-v1.0.1.zip`, and checks the resulting archive's internal
`SHA256SUMS` before exiting. Its output is deterministic for a fixed
`--version` and `--date`.

## If an upstream source changes

- **Content changed:** the fetch or packaging step rejects the bytes; no build
  or bundle is produced.
- **Source deleted or offline:** use this bundle instead of fetching.
- **New upstream version:** it produces a new `textRoot` and a new release. The
  old release and root remain valid and unchanged.

This is the intended guarantee: upstream availability affects whether you can
build *new* versions, not whether an existing release is authentic.
