# CoreBible

An immutable, verifiable, compressed Bible archive that renders entirely in the browser.

**Core edition: Berean Standard Bible (BSB)** — public domain/CC0 worldwide, 66 books, 1,189 chapters, 31,086 verses. Strong's-tagged, content-addressed, and verified before a word is displayed. The KJV tooling is retained as a legacy build but is no longer the core.

**Launching v1.0:** see [`LAUNCH.md`](LAUNCH.md) for the complete GitHub, IPFS, signing, permanence and verification steps. Current release notes: [`RELEASE_NOTES.md`](RELEASE_NOTES.md) (v1.0.1). For a network-free rebuild from pinned sources, see [`REBUILD.md`](REBUILD.md).

**Mirrors:** [GitHub Pages](https://kingdomtech777.github.io/corebible/) · [IPFS site](https://bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm.ipfs.inbrowser.link/) · [source bundle](https://bronze-fashionable-marlin-982.mypinata.cloud/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce) — CIDs, gateways and checksums are in [`MIRRORS.md`](MIRRORS.md). For permanent Arweave storage, see [`ARWEAVE.md`](ARWEAVE.md).

## The archive

| Artifact | Size |
|---|---:|
| Canonical BSB text | 4,176,402 B |
| `gzip -9` | 1,311,811 B |
| `xz -9e` | 968,640 B |
| **CoreBible book shards** | **804,496 B** |
| Dictionary (16,040 tokens, gzip) | 77,028 B |
| Shared prior (2,048 contexts, gzip) | 10,607 B |
| Manifest | 53,694 B |
| **Text core (shards + dictionary + prior + manifest)** | **945,825 B** |
| 66 annotation layers (gzip) | 1,711,837 B |
| Lexicon, 13,760 entries (gzip) | 1,325,557 B |
| **Full study archive** | **3,983,219 B** |

The text core is about 4.42× smaller than the canonical text and 2.4% smaller than `xz`; the point is size **plus** independent book shards, hash verification, and a renderer that needs no server trust. A shared 10.6 KB prior reduces per-book cold-start cost while keeping every book independently decodable. The annotation and lexicon layers are optional, lazy-loaded and separately hashed.

## Strong's provenance

BSB uses the **original Strong's numbers**, not a different or extended numbering:

- 13,760 distinct tags, all in the standard `H1–H8674` / `G1–G5624` ranges;
- no extended/suffix forms in this release;
- 13,760 lexicon entries, zero missing;
- the lexicon is translation-independent; only the alignment is BSB-specific.

## Quickstart

```bash
npm run fetch      # pinned BSB zip + STEPBible TBESG + Open Scriptures HebrewStrong
npm run extract    # BSB USJ -> canonical text + Strong's annotations
npm run lexicon    # build the Greek+Hebrew lexicon layer for the used tags
npm run build      # dictionary, 66 book shards, 66 annotation layers, manifest, seed
npm run verify     # 550 checks + tamper test
npm test           # 17 round-trip, prior, release, spacing, versification, tamper and lexicon tests
npm run publish:check  # validate artifacts, list CIDs and pin commands
npm run serve      # http://localhost:8080/src/renderer/index.html
```

Open the renderer and you should see:

```
Verified · Berean Standard Bible · manifest ✓ · dictionary ✓ · GEN ✓ · annotations ✓
```

The book selector covers all 66 books. Clicking a Strong's word opens the number, original-language form, morphology, tagged phrase and a Greek or Hebrew definition.

## What is in the box

- **`DESIGN.md`** — architecture, threat model, measured results, licensing and roadmap.
- **`spec/`** — canonical text, manifest/Merkle/CID rules, dictionary/codec and lexicon format.
- **`src/codec/`** — dependency-free PPM order-1 range coder shared by Node and the browser.
- **`src/renderer/`** — static HTML + ES modules; WebCrypto verification, Strong's click-through definitions, italics, red letter, paragraph marks.
- **`tools/`** — fetch, BSB USJ extraction, lexicon build, edition build, verify, benchmark, browser check, static server.
- **`dist/`** — BSB manifest, seed, dictionary, 66 book shards, 66 annotation layers and lexicon layer (gitignored).

## Reviewing the data

Generated data lives in two places:

- **`data/build-bsb/`** — human-readable intermediates:
  - `canonical.txt` — the exact BSB text, one verse per line (`GEN 1:1\tIn the beginning…`);
  - `annotations.jsonl` — one JSON record per verse with Strong's spans, italics and red-letter spans;
  - `lexicon.json` — the Greek/Hebrew definitions used for the Strong's panel;
  - `books.json` — chapter/verse structure and the 16 omitted verses.
- **`dist/`** — published artifacts:
  - `manifest.json` — roots, hashes, CIDs, all 66 book entries and layers;
  - `dictionary.cbd.gz`, `prior.cbp.gz`, `release.json`/`release.txt`, `keys/corebible.pub`, `books/*.cbb`, `layers/*.json.gz` — compressed/gzipped;
  - `seed.json` / `seed.txt` — the tiny bootstrap;
  - `build-report.json`, `pin-report.json` — size/pin reports.

Review commands (they decode the published shards, not just the intermediates):

```bash
npm run inspect -- files
npm run inspect -- manifest
npm run inspect -- book GEN 1       # one chapter
npm run inspect -- book GEN 0       # entire book
npm run inspect -- verse GEN 1 1    # text + tokens + Strong's spans
npm run inspect -- lexicon H7225
```

The renderer also shows one chapter at a time, with a Chapter selector and previous/next buttons. The URL fragment stores the location (`#GEN/2`), so reloading or sharing the link restores the same book and chapter.

## Distribution and IPFS

The signed site and release are live on GitHub Pages and GitHub Releases. IPFS publication is not yet pinned; `publish:check` reports `ipfsAvailable: false` and writes `dist/pin-report.json` with the exact pin commands.

The data is plain static files, so the viewing side needs no Node/npm — only a static HTTP server or an IPFS gateway:

```bash
npm run package:site     # creates site/ (renderer + codec + data), ~4.1 MB / 153 files
python3 -m http.server 8080
# open http://localhost:8080/site/
```

For IPFS:

1. Install and start Kubo (`ipfs init`, `ipfs daemon`).
2. Pin the data artifacts as raw blocks:
   ```bash
   npm run publish:check   # inspect CIDs and commands
   npm run publish:pin     # ipfs block put --cid-codec=raw … + ipfs pin add
   ```
   The 1.3 MB lexicon uses `--allow-big-block`; all other artifacts are small.
3. Publish the self-contained site as a directory:
   ```bash
   ipfs add -r --cid-version=1 site
   # open https://<gateway>/ipfs/<directory CID>/
   ```

The per-artifact CIDs are raw-block CIDs of the compressed files; the site directory CID is a UnixFS directory containing the renderer and data. The renderer verifies the manifest and every shard regardless of which gateway serves them.

**Offline rebuild:** the release includes `corebible-sources-v1.0.1.zip`, containing the exact pinned BSB, TBESG and HebrewStrong inputs plus the derived canonical text, annotations and lexicon. It allows a network-free rebuild that reproduces the published roots. See [`REBUILD.md`](REBUILD.md).

## Signing and the trust anchor

`dist/release.json` is a separate ECDSA P-256 SHA-256 signature over a descriptor
containing:

- `manifestRoot` — the whole archive;
- `textRoot` — the 66-book Merkle root;
- `rendererRoot` — the renderer/codec file hashes;
- dictionary, prior and source hashes;
- `keyId` — the SHA-256 fingerprint of the public key.

The renderer verifies the signature before calling the page “signed” and shows
the fingerprint. The CLI checks it too:

```bash
npm run sign:init     # create keys/ (private key stays local; never commit)
npm run sign          # sign dist/manifest.json -> dist/release.json
npm run verify:release
```

The hosting server is **not** the trust root. Publish the `keyId` and
`manifestRoot` through a channel independent of the archive host — DNS TXT, an
HTTPS `.well-known` file, signed release notes, a printed seed, or a timestamp.
A malicious host can serve a modified renderer that lies about verification;
compare the displayed fingerprint with the out-of-band value, or verify the
`site/` files independently. See `spec/release.md`.

The current demo key fingerprint is `aff0101b…`. The private key lives in
`keys/` (gitignored) and is not distributed.

## Verification chain

1. Recompute the manifest root from canonical JSON.
2. Verify the dictionary artifact and plaintext; parse it.
3. For each book: verify the shard artifact, decode it, recompute its canonical leaf hash.
4. Verify each annotation layer and the lexicon layer.
5. Recompute `textRoot` over all 66 book leaves.
6. Only then render.

The canonical text includes the standard 66-book Protestant versification, with the 16 critical-text omissions (Matthew 17:21, 18:11, 23:14; Mark 7:16, 9:44, 9:46, 11:26, 15:28; Luke 17:36, 23:17; John 5:4; Acts 8:37, 15:34, 24:7, 28:29; Romans 16:24). Those gaps are stored explicitly as `omitted` verses so verse numbering stays correct.

## Source and license

**BSB text and Strong's tagging:** the Berean Standard Bible was dedicated to the public domain on 30 April 2023. All uses are permitted, including commercial redistribution; no attribution is required; the “Berean” name is not used for modified texts. The Strong's-tagged USJ release is CC0. Source: https://github.com/BSB-publishing/bsb2usfm, v5.24, zip SHA-256 `428318b1…`.

**Lexicons:** STEPBible TBESG (Greek) and Open Scriptures HebrewStrong (Hebrew), both CC BY 4.0 with attribution. The TBESH Hebrew file is not used because its Meaning column is the Abridged BDB by Online Bible and its header asks for permission before use.

Code is MIT (`LICENSE`); specifications and docs are CC0 (`LICENSE-SPECS`). See `NOTICE.md` and `DESIGN.md` §14.

## Status

- 17/17 tests pass.
- 550/550 verifier checks pass.
- Clean rebuild is byte-identical.
- Headless Firefox 162 verifies Genesis (1,533 verses, 33,589 Strong's spans, 758 supplied-word italics) and Jonah (48 verses, H1697).
- Screenshots: `test/artifacts/render-bsb.png`, `render-bsb-strong.png`, `render-bsb-jonah.png`.

## Legacy KJV

The KJV edition is no longer built by default. Its tooling remains for reference:

```bash
npm run extract:kjv
npm run lexicon:kjv
npm run build:kjv      # writes dist/kjv/ so it cannot overwrite the BSB core
npm run verify:kjv
```

The KJV remains subject to the UK Crown rights described in `DESIGN.md` §14; BSB is the worldwide-clean core.

## Next tier

The shared prior is implemented. The next tier is an order-2/context-mixing model or grouped/global streams with checkpoints, dictionary front-coding, signed/timestamped publication, and the remaining annotation layers (notes, headings, cross-references).
