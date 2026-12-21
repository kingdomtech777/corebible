# CoreBible — an immutable, verifiable, compressed Bible archive

**Core edition:** Berean Standard Bible (BSB), public domain/CC0 worldwide
**Status:** full 66-book BSB built, verified, and rendered in the browser
**Legacy:** KJV tooling retained as an optional build; no longer the core

---

## 1. The idea

CoreBible stores scripture as **content-addressed parts that fit together** rather than as one opaque file:

- the text is compressed with a small, deterministic codec;
- every book is an independently verifiable shard;
- a manifest binds the shards into one archive;
- a tiny seed is enough to find and verify everything;
- a client-only renderer checks every hash before displaying a word;
- annotations and lexicons are separate hash-verified layers.

The tree metaphor maps directly:

```
                    seed.json  (fruit: bootstrap + recovery)
                        │
                 manifest.json  (trunk: schema, roots, CIDs)
                  ┌─────┼──────────────┬──────────────┐
             dictionary  books/GEN.cbb  books/…       layers/…
             (shared)       │               │              │
                          verses          verses        Strong's / italics
                         (leaves)        (leaves)       red letter / lexicon
```

The renderer is the fruit that can reproduce the tree: given the seed, the specs, and the shards, anyone can rebuild, re-encode, and re-publish the archive without changing the text identity.

---

## 2. Principles

1. **Hash the logical form, not the container.** The canonical text is hashed; the compressed shard has its own transport hash. A future codec changes the shard hash and CID but not the book identity.
2. **Verify before render.** Nothing is displayed until the manifest root, dictionary, shard, decoded canonical bytes and layers all check out.
3. **One seed, many shards.** Any subset of books can be fetched independently; an edition's shared dictionary and manifest are the required context.
4. **Smallest faithful representation.** Encode the exact surface text. Strong's is an overlay, never the primary encoding.
5. **Boring primitives.** SHA-256, UTF-8, integer arithmetic coding, canonical JSON, raw JavaScript. No framework, no build step, no runtime dependencies.
6. **Reproducible by construction.** Pinned sources, deterministic extraction, deterministic gzip, no timestamps, golden hashes.

---

## 3. Threat model

| Property | Mechanism | Status |
|---|---|---|
| **Integrity** — bytes are exactly what the archive says | SHA-256 over canonical text and every artifact; Merkle root | Implemented and tested |
| **Textual accuracy** — faithful BSB digitization | pinned BSB release, deterministic USJ extraction, source hash | Implemented |
| **Authenticity** — who published this | signatures / timestamping | Not yet (roadmap) |
| **Availability** — the data still exists | IPFS pinning, mirrors, future Filecoin/Arweave | Mirrors + CIDs; persistence is operational |

A hash proves *integrity*, not *truth*. CoreBible records provenance and a reproducible build. It is honest about what it does not prove.

---

## 4. BSB source and canonical text — `CB-TEXT/1`

### 4.1 Source

| Field | Value |
|---|---|
| Translation | Berean Standard Bible (BSB) |
| Release | `v5.24` |
| Repository | `https://github.com/BSB-publishing/bsb2usfm` |
| File | `BSB_strongs_usj.zip` |
| SHA-256 | `428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3` |
| Licence | CC0 1.0 / public domain, dedicated 30 April 2023 |
| Format | USJ JSON, one file per book, with `w` Strong's tags |

The BSB release also documents bundled third-party data (STEPBible lexicons,
OSHB morphology, UBS versification). CoreBible does not take those layers from
the BSB bundle; the lexicon layers are built separately from the sources in §9.

### 4.2 Extraction profile

`tools/extract_bsb.py` walks every USJ file in document order:

- keep verse text, `w` Strong's spans, `add` supplied-word spans and `wj`
  words-of-Christ spans;
- exclude notes, references, headings (`h`, `toc*`, `mt1`, `s1`–`s3`, `r`),
  footnote characters (`ft`, `fqa`, `fr`) and non-verse paragraph headers;
- treat each `para` block as a space boundary;
- take chapter/verse numbers from the USJ `sid` references;
- treat `d` paragraphs as verse content: BSB prints Psalm superscriptions inside
  verse 1, as the KJV does.

### 4.3 Canonical format

UTF-8, LF, one verse per line:

```
<USFM> <chapter>:<verse>\t<text>\n
```

Whitespace runs collapse to one ASCII space; verse edges are trimmed; NFC is
asserted. Tokenization:

```
[A-Za-zÆæ]+(?:['’\-–—][A-Za-zÆæ]+)* | \d{1,3}(?:,\d{3})+ | \d+ | [^\sA-Za-z0-9]
```

Comma-grouped numbers (`120,000`) stay one token so thousands separators are not
mistaken for punctuation.

### 4.4 Counts and hashes

| Measurement | Value |
|---|---|
| Books / chapters / verses | 66 / 1,189 / 31,086 |
| Omitted verses | 16 (critical-text omissions, listed in §8) |
| Canonical bytes | 4,176,402 |
| Tokens | 843,300 |
| Distinct tokens | 16,040 |
| `sha256(canonical.txt)` | `b6cd26c83f0d0e3293febdadd6db8057eb9a056c5d7bd5827d91f4b2fbfe1a64` |
| `textRoot` | `d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539` |

The 16 omitted verses are stored explicitly as `omitted` verse coordinates, so
verse numbering stays correct (e.g. Matthew 17 has no verse 21).

---

## 5. Identity model

### 5.1 Book leaf hash

```
leaf = SHA-256(
  "corebible/text/1" ‖ 0x00 ‖ USFM ‖ 0x00 ‖ uint32be(length) ‖ canonicalBookBytes
)
```

The leaf hash is codec-independent: re-encode the book with a different codec
and the leaf hash stays the same.

### 5.2 Text root

A Merkle tree over the 66 book leaf hashes, in canonical book order:

```
internal = SHA-256("corebible/text/1" ‖ 0x01 ‖ left ‖ right)
```

An odd final node is promoted unchanged. The root is `textRoot`.

### 5.3 Artifact hash and CID

Each shard is published as one IPFS raw block, so its CIDv1 is a direct encoding
of its SHA-256:

```
CIDv1 = 0x01 (CIDv1) ‖ 0x55 (raw) ‖ 0x12 0x20 (sha2-256, 32 bytes) ‖ digest
```

Base32-lower with a `b` prefix. Example, Genesis:

```
leaf        9a09b970e2046cefada039d168eb1c4e7531821376271978e4774c556e24e6b8
artifact    9bc0889dbe1c53387cd11e608dbcc815fc34977b1852db700b4ae204163fa997
CID         bafkreie3ycej3pq4km4hzui6mcg3zsav7q2jo6yyklnxac2k4icbmp5js4
```

### 5.4 Manifest root

```
manifestRoot = SHA-256(
  "corebible/manifest/1" ‖ 0x00 ‖ uint32be(length) ‖ canonicalJson(manifestWithoutRoot)
)
```

---

## 6. Dictionary and shared prior

All books in an edition share one dictionary.

```
"CBD1" ‖ count ‖ { length, UTF-8 token, frequency } × count
```

- Ordered by descending corpus frequency, UTF-8 byte order tie-break.
- Rank = index = the codec alphabet.
- Frequencies are the static order-0 distribution.
- `dictionary.sha256` hashes the uncompressed bytes; `dictionary.artifact` hashes
  the gzip file.

BSB: **16,040 tokens**, 145,993 bytes raw, **77,028 bytes gzip**.

### 6.1 Shared prior — `CBP1`

The prior is a small shared order-1 model: for the 2,048 most frequent contexts,
it stores the top 4 successor token ranks. Every book clones this prior into its
PPM contexts before coding, then adapts independently. The book header carries
the prior hash, so a shard cannot be decoded with the wrong prior.

- 15,055 bytes raw / **10,607 bytes gzip**.
- It reduces book shards from 825,414 to **804,496 bytes** (−20.9 KB).
- Net saving after the prior itself: about **10.3 KB**, with book-level
  independence preserved.
- A full global stream saves about 46 KB, but requires decoding from the start
  or storing large model checkpoints. A raw-text primer was measured and was
  net worse. Grouping books recovers more size but gives up per-book fetch.

---

## 7. Book codec — `CB-BOOK/5`

### 7.1 Header

```
"CBB5" ‖ version=5 ‖ USFM[3] ‖ flags=0 ‖ spacingId
dictCount ‖ priorHash[32] ‖ canonicalLeafHash[32] ‖ canonicalBytesLength
verseCount ‖ tokenCount[verseCount]
exceptionCount ‖ { verseIndex, tokenIndex, joinBit } * exceptionCount
streamLength ‖ range-coded stream
```

The chapter/verse structure (including omitted verses) is shared metadata in the
manifest, so the shard stores only token counts and spacing exceptions.

### 7.2 Token coding

Order-1 PPM with PPM-C escapes:

- context = previous token rank;
- a hit is coded in the context interval;
- a miss codes an escape (frequency = distinct successors) and then the token
  in the static order-0 distribution from the dictionary;
- both sides update contexts identically.

The first token of a book is order-0. Contexts persist across verse boundaries
within a book and reset at the start of each book, so every shard is
independently decodable with only the shared dictionary and optional prior. The
prior is cloned per book; the encoder and decoder update it identically.

### 7.3 Range coder

32-bit carry-handling range coder, integer-only:

- binary `encodeBit` / `decodeBit`;
- multi-symbol `encodeSymbol(cum, freq, total)` / `decodeTarget(total)` +
  `consume(cum, freq)`.

No floating point, no trained model file, deterministic in Node and the browser.

### 7.4 Spacing

Two deterministic profiles:

- `kjv/1` — no space before `. , ; : ! ? ) ] } ’ ” —`, no space after `( [ { ‘ “`;
- `bsb/1` — the same, but em dashes may carry their surrounding spaces.

The encoder computes the actual space-before bit for every token and stores only
mismatches as exceptions. BSB has **900** exceptions across 31,086 verses (its
em-dash and quotation typography is not perfectly uniform). The decoder applies
the profile then the exceptions, so the text is exact.

### 7.5 Why not Strong's-first

Strong's numbers annotate original-language words, not English words. BSB's
tagging is word/phrase-level and tied to BSB wording; it cannot reproduce the
surface text on its own. CoreBible stores the exact surface text and keeps
Strong's as a separate layer.

---

## 8. Versification and omitted verses

BSB follows the standard 66-book Protestant versification with 16 critical-text
omissions:

| Book | Omitted |
|---|---|
| Matthew | 17:21, 18:11, 23:14 |
| Mark | 7:16, 9:44, 9:46, 11:26, 15:28 |
| Luke | 17:36, 23:17 |
| John | 5:4 |
| Acts | 8:37, 15:34, 24:7, 28:29 |
| Romans | 16:24 |

Each book entry stores `structure` (maximum verse number per chapter) and
`omitted` (chapter/verse pairs). The decoder generates refs `1..max` per chapter
and skips omitted numbers, so a chapter with a gap keeps its real verse
numbering.

---

## 9. Annotations and lexicon

### 9.1 Annotation layers

One layer per book: `layers/<USFM>.annotations.json.gz`, canonical JSON:

```json
{
  "usfm": "GEN",
  "records": [
    {
      "b": "GEN", "c": 1, "v": 1, "n": 27,
      "w": [[0, 3, "strong:H7225", "", "", ""]],
      "add": [[4, 6]],
      "red": [],
      "par": []
    }
  ]
}
```

- `w` — `[tokenStart, tokenEnd, lemma, morph, src, type]`; BSB puts standard
  Strong's numbers in the `lemma` field as `strong:H####` / `strong:G####`.
- `add` — BSB supplied-word spans (italics).
- `red` — BSB words-of-Christ spans (`wj`), where present.
- `par` — paragraph marks; BSB paragraphs are currently represented as spacing,
  not `¶` markers.
- `n` — token count for validation.

The 66 layers total 13,918,339 bytes raw / **1,711,837 bytes gzip**.

### 9.2 Strong's provenance — original, not extended

The BSB release uses **standard Strong's numbers**:

- 13,760 distinct tags, all in `H1–H8674` / `G1–G5624`;
- no extended (`H9000+`, `G6000+`) or suffix (`G3972G`) forms;
- no multiple-number tags in this release;
- 13,760 lexicon entries, **zero missing**.

The lexicon is translation-independent; only the alignment is BSB-specific.
KJV's CrossWire tags are separate and are not reused for BSB.

### 9.3 Lexicon layer

`layers/lexicon.json.gz`, shared by the edition:

- Greek: STEPBible TBESG, commit `5de0a47f…`, SHA-256 `734a5b64…`, CC BY 4.0.
- Hebrew: Open Scriptures HebrewStrong, commit `21c9add1…`, SHA-256 `a628f4f8…`,
  CC BY 4.0; underlying Strong's Hebrew dictionary public domain.
- Filtered to the BSB-used tags: **5,297 Greek + 8,463 Hebrew = 13,760 entries**.
- 5,288,147 bytes raw / **1,325,557 bytes gzip**.
- Each entry carries `source` and `license`; the renderer shows the credit.
- TBESH is not used: its Meaning column is the Abridged BDB by Online Bible and
  its header asks for permission before those definitions are used.

---

## 10. Manifest, seed, editions

### 10.1 Manifest

Canonical JSON with:

| Field | Meaning |
|---|---|
| `spec` | `corebible/1` |
| `edition` | BSB, v5.24, licence |
| `source` | repo, tag, zip hash, extraction note |
| `canonical` | codec, plaintext hash, bytes, counts, `textRoot`, omitted count |
| `dictionary` | codec, count, plaintext/artifact hashes, bytes, CID |
| `codec` | `CB-BOOK/5`, alphabet, PPM model, prior and spacing profile |
| `books` | all 66: USFM, name, chapters, verses, bytes, leaf hash, structure, omitted, artifact, CID |
| `layers` | 66 annotation layers + lexicon |
| `publishedBooks` | all 66 |
| `renderer` | SHA-256 of every renderer/codec file |
| `root` | manifest root |

BSB: **53,694 bytes**, root `a934631e…`.

### 10.2 Seed

`seed.json` / `seed.txt`: root, manifest hash/CID, `textRoot`, dictionary,
books, layers, renderer hashes, gateways, recovery instructions. Small enough to
print or paste.

### 10.3 Signed release

`dist/release.json` is a separate ECDSA P-256 SHA-256 attestation over a
descriptor containing `manifestRoot`, `textRoot`, `rendererRoot`
(`SHA-256(canonicalJson(manifest.renderer))`), dictionary/prior/source hashes,
and `keyId` (the public-key fingerprint). The renderer verifies the signature
before claiming a release is signed; the CLI verifier checks it too.

The **key fingerprint is the identity anchor** and must be published through a
channel independent of the archive host: DNS TXT, an HTTPS `.well-known` file,
signed release notes, a printed seed, or a timestamp. The hosting URL is not the
trust root. See `spec/release.md`.

The private key lives in `keys/` (gitignored) and is never distributed. The demo
release uses key `aff0101b…`; a real publication should use a dedicated,
offline-protected key.

### 10.4 Editions

`dist/editions.json` lists the published editions. It currently contains one
entry: BSB at `/dist`. The renderer hides the edition selector when there is only
one edition.

The KJV is a **legacy** build: its scripts remain, and `npm run build:kjv` writes
`dist/kjv/` so it cannot overwrite the BSB core.

---

## 11. Client-only renderer

Static HTML + ES modules, no framework or runtime dependency, no server trust.

1. fetch `manifest.json`; recompute the manifest root.
2. fetch and verify `release.json` (signature + roots), `dictionary.cbd.gz` and `prior.cbp.gz`; parse.
3. fetch the selected book shard; verify artifact hash.
4. decode with the dictionary, structure and omitted verses; recompute the leaf
   hash.
5. fetch and verify that book's annotation layer and the lexicon layer.
6. only then render.

WebCrypto SHA-256, `DecompressionStream('gzip')`, `textContent`/DOM construction
(no `innerHTML` with archive data), strict CSP, top-level `await` so the load
event means verification finished.

Features: all 66 books with a chapter selector and previous/next navigation
(one chapter rendered at a time), a URL fragment (`#GEN/2`) that survives reloads
and deep links, Strong's click-through definitions,
supplied-word italics, red-letter spans, verified-hash panel, visible refusal
state.

Browser check (Firefox 162 headless over Marionette):

```
GEN: 1,533 verses, 33,589 Strong's spans, 758 italics
H7225: “In the beginning” → רֵאשִׁית / rêʼshîyth / “first”
JON: 48 verses, H1697 → דָּבָר / “word”
```

---

## 12. Distribution and permanence

```
dist/
├── editions.json
├── manifest.json
├── seed.json / seed.txt
├── dictionary.cbd.gz
├── prior.cbp.gz
├── release.json / release.txt
├── keys/corebible.pub
├── books/{GEN,EXO,…,REV}.cbb
├── layers/{GEN,EXO,…,REV}.annotations.json.gz
├── layers/lexicon.json.gz
└── build-report.json
```

### 12.1 Reviewing the data

- `data/build-bsb/canonical.txt` — exact text, one verse per line.
- `data/build-bsb/annotations.jsonl` — Strong's/italic/red-letter spans.
- `data/build-bsb/lexicon.json` — definitions.
- `dist/manifest.json`, `dist/books/*.cbb`, `dist/layers/*.json.gz` — published
  artifacts.

`npm run inspect -- book GEN 1`, `verse GEN 1 1`, `lexicon H7225`, `manifest`
and `files` decode and print the published data.

### 12.2 IPFS and static hosting

`tools/publish.mjs` verifies every artifact, computes its raw-block CID and
writes `dist/pin-report.json`. With a local Kubo daemon, `--pin` runs
`ipfs block put --cid-codec=raw --mhtype=sha2-256` (plus `--allow-big-block` for
the 1.3 MB lexicon) and `ipfs pin add`.

`tools/package_site.mjs` creates a self-contained `site/` (renderer + codec +
signed manifest + all shards/layers, ~4.1 MB / 153 files). It can be served by any
static HTTP server or published as a directory:

```
ipfs add -r --cid-version=1 site
```

The viewing side needs no Node/npm; ES modules and `fetch` require HTTP or an
IPFS gateway rather than `file://`. Content addressing is not persistence: use
multiple pinning providers, an HTTP/git mirror, future Filecoin/Arweave,
OpenTimestamps, and periodic re-verification.

---

## 13. Reproducible build and verification

```bash
npm run fetch      # pinned BSB zip + TBESG + HebrewStrong, SHA-256 verified
npm run extract    # BSB USJ -> canonical + annotations + books.json
npm run lexicon    # BSB-used tags -> lexicon layer
npm run build      # dictionary, 66 shards, 66 layers, manifest, seed
npm run sign       # sign the release (requires keys/)
npm run verify     # 550 checks + tamper test
npm test           # 17 tests
npm run publish:check
npm run package:site
npm run inspect -- book GEN 1
npm run serve
```

- 17/17 tests pass.
- 550/550 verifier checks pass.
- Clean rebuild is byte-identical.
- A middle-byte flip, truncation, wrong dictionary and edited manifest all fail
  closed.
- The renderer refuses to display on any data, prior or release mismatch.

---

## 14. Measured results

| Artifact | Bytes |
|---|---:|
| Canonical BSB text | 4,176,402 |
| `gzip -9` | 1,311,811 |
| `xz -9e` | 968,640 |
| **Book shards** | **804,496** |
| Dictionary (gzip) | 77,028 |
| Shared prior (gzip) | 10,607 |
| Manifest | 53,694 |
| **Text core** | **945,825** |
| 66 annotation layers (gzip) | 1,711,837 |
| Lexicon, 13,760 entries (gzip) | 1,325,557 |
| **Full study archive** | **3,983,219** |

The text core is 4.42× smaller than the canonical text and 2.4% smaller than
`xz`. The value is not only size: independently decodable books, hash
verification, a small decoder, and a client-only renderer.

BSB stats: 66 books / 1,189 chapters / 31,086 verses / 16 omitted / 843,300
tokens / 16,040 dictionary tokens / 2,048 prior contexts / 900 spacing exceptions.

---

## 15. Licensing

| Layer | Status |
|---|---|
| BSB surface text and Strong's tagging | CC0 1.0 / public domain, dedicated 30 April 2023; all uses permitted, no attribution required; “Berean” name not used for modified texts |
| STEPBible TBESG Greek lexicon | CC BY 4.0; credit STEPBible.org and Tyndale House Cambridge |
| Open Scriptures HebrewStrong | CC BY 4.0; credit the Open Scriptures Hebrew Bible Project; underlying Strong's Hebrew dictionary public domain |
| KJV legacy text | Public domain outside the UK; UK rights vested in the Crown and administered by Cambridge University Press; permission required to publish the complete AV there |
| CoreBible code/specs | To be chosen (suggested MIT/Apache-2.0 for code, CC0 for specs) |

The BSB release bundles some separately licensed datasets; CoreBible's lexicon
layers are built independently from the sources above. See `NOTICE.md`.

---

## 16. Limitations and risks

1. **No signatures yet.** Hashes prove integrity, not authorship. Ed25519 +
   OpenTimestamps are next.
2. **Spacing exceptions.** BSB typography needs 900 exceptions; they are small
   and verified, but not zero.
3. **Text core vs xz.** BSB's text core is only slightly smaller than `xz`;
   per-book independence and verification are the main gains.
4. **Lexicon size.** 1.33 MB gzip for 13,760 entries, larger than the text core;
   optional and lazy-loaded.
5. **Annotation size.** 1.71 MB gzip for 66 layers.
6. **BSB omissions.** The 16 critical-text omissions are deliberate and stored
   explicitly; editions that include them would be a different text.
7. **Browser support.** ES modules, top-level await, WebCrypto and
   `DecompressionStream` required.
8. **IPFS persistence is operational.** Pinning can stop; mirrors can disappear.
9. **No erasure coding yet.**
10. **KJV is legacy.** It remains under UK Crown considerations and is not the
    worldwide-clean core.

---

## 17. Roadmap

1. Sign/publish: Ed25519 signatures, OpenTimestamps, CAR bundle, multiple pinning
   providers.
2. Codec tier 2: order-2/CM; grouped streams or a global stream with
   checkpoints; dictionary front-coding; target a smaller text core. The
   shared prior is implemented (net ~10 KB saving).
3. Remaining layers: notes, headings, cross-references, paragraph marks.
4. Multi-edition support: KJV (legacy), PCE, Scrivener, original-language texts.
5. Search index, interlinear view, offline single-file bundle, PWA.

The invariants: `textRoot` changes only when the text changes; every artifact is
content-addressed; the renderer verifies before it renders.

---

## 18. File map

```
corebible/
├── DESIGN.md                     this document
├── README.md                     quickstart
├── NOTICE.md                     third-party attribution and licences
├── package.json                  scripts, no runtime dependencies
├── spec/
│   ├── canonical-text.md         CB-TEXT/1 extraction, KJV + BSB profiles
│   ├── manifest.md               manifest, seed, Merkle and CID rules
│   ├── codec.md                  CB-DICT/1, CBP1 and CB-BOOK/5
│   ├── prior.md                  shared order-1 prior
│   ├── lexicon.md                lexicon layer format and licence rules
│   └── release.md                signed-release format and trust anchors
├── tools/
│   ├── fetch_source.py           pinned downloads + SHA-256 checks
│   ├── extract_bsb.py            BSB USJ -> canonical text + annotations
│   ├── extract_osis.py           KJV OSIS -> canonical text + annotations (legacy)
│   ├── build_lexicon.py          TBESG + HebrewStrong -> lexicon layer
│   ├── build_bsb.mjs             BSB core build (dictionary, prior, shards, layers)
│   ├── build.mjs                 KJV legacy build (dist/kjv)
│   ├── verify.mjs                edition-aware verifier + tamper test
│   ├── publish.mjs               CID/pin validation and report
│   ├── sign_release.mjs          ECDSA release signing and verification
│   ├── package_site.mjs          self-contained static/IPFS site
│   ├── inspect.mjs               human-readable data inspection
│   ├── browser-check.mjs         headless Firefox verification
│   └── serve.mjs                 static server
├── src/codec/                    shared Node/browser codec modules
├── src/renderer/                 verify-before-render client
├── test/                         BSB round-trip, spacing, versification, tamper tests
├── data/source/                  pinned downloads (gitignored)
├── data/build-bsb/               BSB extraction (gitignored)
├── data/build/                   KJV extraction (legacy, gitignored)
└── dist/                         BSB core artifacts (gitignored); dist/kjv for legacy
```
