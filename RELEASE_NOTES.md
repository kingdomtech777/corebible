# CoreBible v1.0.1 — Berean Standard Bible

Released: 2026-12-21

CoreBible v1.0 is a complete, content-addressed, verifiable BSB archive with a
client-only browser renderer and a signed release.

## Changes in v1.0.1

- The renderer status line now shows `signed ✓`, matching the other verified
  components. This is a display-only change: the release signature was already
  verified before rendering in v1.0.0.
- Bible data, dictionary and lexical layers are unchanged. `textRoot` is
  identical to v1.0.0 (`d0430155…`); only the renderer hash, manifest root and
  release signature changed.
- v1.0.1 supersedes v1.0.0. The v1.0.0 tag and release remain available for
  audit.

## What is included

- BSB 5.24, 66 books, 1,189 chapters, 31,086 verses (16 critical-text omissions).
- 16,040-token shared dictionary and a 2,048-context shared prior.
- 66 independently decodable book shards, 66 annotation layers, and a 13,760-entry
  Greek/Hebrew lexicon layer.
- Standard original Strong's numbers (no extended/suffix forms), with definitions
  from STEPBible TBESG and Open Scriptures HebrewStrong (CC BY 4.0).
- Client-only renderer with verify-before-render, chapter navigation, deep links
  (`#GEN/2`), a Strong's panel, and a Copy link button.
- ECDSA P-256 signed release over the manifest, text root, renderer root,
  dictionary/prior/source hashes and the public-key fingerprint.
- An offline source bundle, `corebible-sources-v1.0.1.zip` (10,798,877 bytes),
  containing the exact pinned BSB, TBESG and HebrewStrong inputs plus the
  derived canonical text, annotations, book metadata and lexicon. It supports a
  network-free rebuild that reproduces the published roots; see `REBUILD.md`.

## Roots

```
manifestRoot  f55bc70bb7164e9402beaedcb8041fd08132b377e3caa9fa085a52a8ce0261e3
textRoot      d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
rendererRoot  4453df870fd0cf018275ded5ec3dcc9dc4db024ae735851ccb040b91ab450e7b
keyId         aff0101bca9b7ad18c568c745e7a64085be93d7bd100e575c51381da229405de
```

## IPFS mirrors

- Site directory CID:
  `bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm`
  - https://bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm.ipfs.inbrowser.link/
  - https://ipfs.io/ipfs/bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm/
- Source bundle CID:
  `bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce`
  - https://bronze-fashionable-marlin-982.mypinata.cloud/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce
  - SHA-256 `32b521659629164850c78b64a042385925aac8e962187e2d6969724d04ef1b1c`

Pinata's Free gateway does not serve HTML; use one of the gateways above for
the site. Full CID, gateway and verification details: `MIRRORS.md`.

## Sizes

| Artifact | Bytes |
|---|---:|
| Book shards | 804,496 |
| Dictionary (gzip) | 77,028 |
| Shared prior (gzip) | 10,607 |
| Manifest | 53,694 |
| Text core | 945,825 |
| 66 annotation layers (gzip) | 1,711,837 |
| Lexicon, 13,760 entries (gzip) | 1,325,557 |
| Full study archive | 3,983,219 |
| Packaged site (153 files) | 4,108,183 |

## Verification

```bash
npm run fetch:bsb
npm run extract
npm run lexicon
npm run build
npm run package:site
npm test
npm run verify
npm run verify:release
```

`npm run verify` checks 550 conditions, including every shard, layer, the shared
prior and the signed release. `npm test` runs 17 tests.

## Licence

- Code: MIT (`LICENSE`).
- Specifications and documentation: CC0 (`LICENSE-SPECS`).
- BSB text and Strong's tagging: CC0/public domain (dedicated 30 April 2023).
- STEPBible TBESG and Open Scriptures HebrewStrong: CC BY 4.0.
- KJV legacy tooling: see `NOTICE.md`; not part of the core.

## Known limitations

- One BSB edition, not a manuscript collation.
- The release key is a project demo key; rotate it for a formal publication.
- The text core is 2.4% smaller than `xz`; the main gains are independent book
  shards, hash verification and a client-only renderer.
- Per-chapter independent fetching is not implemented; chapters are a view over
  a verified book shard.

## Assets

- `corebible-site-v1.0.1.zip` — self-contained static/IPFS site.
- `corebible-data-v1.0.1.zip` — manifest, dictionary, prior, shards, layers,
  release and seed.
- `corebible-sources-v1.0.1.zip` — pinned raw sources, derived audit files,
  provenance, checksums and offline rebuild instructions.
- `manifest.json`, `release.json`, `release.txt`, `seed.json`, `seed.txt`.
- `SHA256SUMS`.
- `release.json.ots` — OpenTimestamps proof, once stamped.
