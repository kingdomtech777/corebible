# CB-MANIFEST/1 — manifest, seed, Merkle tree and CIDs

## 1. Canonical JSON

The manifest and seed are JSON with:

- object keys sorted by UTF-16 code units (`Array.prototype.sort()` order);
- no insignificant whitespace;
- UTF-8 encoding;
- only strings, booleans, integers, arrays and objects;
- strings escaped by `JSON.stringify` (control characters escaped, other Unicode emitted as UTF-8).

`canonicalJson` in `src/codec/util.mjs` implements this and is shared by Node and the browser.

## 2. Manifest example

```json
{
  "spec": "corebible/1",
  "edition": {...},
  "source": {...},
  "canonical": {
    "codec": "CB-TEXT/1",
    "sha256": "b451…a598",
    "bytes": 4439557,
    "books": 66,
    "chapters": 1189,
    "verses": 31102,
    "tokens": 914859,
    "textRoot": "f7b5…17c5"
  },
  "dictionary": {
    "codec": "CB-DICT/1",
    "count": 13748,
    "sha256": "1420…905b",
    "artifact": "8378…eb44",
    "artifactBytes": 77028,
    "compression": "gzip",
    "cid": "bafkrei…"
  },
  "prior": {
    "codec": "CBP1",
    "contexts": 2048,
    "successors": 4,
    "sha256": "ad31…2254",
    "artifact": "91fb…7ac6",
    "artifactBytes": 10607,
    "compression": "gzip",
    "cid": "bafkrei…"
  },
  "codec": {
    "id": "CB-BOOK/5",
    "alphabet": 16040,
    "model": "ppm-order1/1",
    "order0": "static-corpus-frequency/CB-DICT/1",
    "prior": "CBP1",
    "spacing": "bsb/1"
  },
  "books": [
    {
      "usfm": "GEN",
      "name": "Genesis",
      "chapters": 50,
      "verses": 1533,
      "bytes": 201906,
      "sha256": "9a09…e6b8",
      "structure": [31, 25, "…"],
      "codec": "CB-BOOK/5",
      "artifact": "602c…e689",
      "artifactBytes": 38809,
      "cid": "bafkrei…"
    }
  ],
  "layers": {...},
  "publishedBooks": ["GEN", "EXO", "…", "REV"],
  "renderer": {"src/renderer/app.mjs": "…"},
  "root": "658e…076c"
}
```

`books` lists **all 66 books**, whether or not their shard is published. `structure` is the number of verses in each chapter, in order; it is shared metadata used by the codec and is not repeated in the shard.

## 3. Book leaf hash and textRoot

### 3.1 Leaf preimage

```
"corebible/text/1" ‖ 0x00 ‖ USFM(3 bytes) ‖ 0x00 ‖ uint32be(length) ‖ canonicalBookBytes
```

`canonicalBookBytes` is the book's canonical lines exactly as defined by `CB-TEXT/1`, in order, with a trailing `\n` on every line.

```
leaf[book] = SHA-256(preimage)
```

### 3.2 Merkle tree

Leaves are ordered by canonical book order. For each level:

```
internal = SHA-256("corebible/text/1" ‖ 0x01 ‖ left[32] ‖ right[32])
```

If a level has an odd number of nodes, the final node is promoted unchanged. The single remaining node is `textRoot`.

## 4. Manifest root

The manifest's `root` excludes itself:

```
manifestRoot = SHA-256(
  "corebible/manifest/1" ‖ 0x00 ‖ uint32be(length) ‖ canonicalJson(manifestWithoutRoot)
)
```

Verification: parse the manifest, delete `root`, compute the same preimage and hash, compare.

## 5. Artifact hash and IPFS CID

Every published file is one raw IPFS block.

```
artifact = SHA-256(file bytes)
CIDv1   = 0x01 0x55 0x12 0x20 ‖ artifact
```

`0x01` = CIDv1, `0x55` = raw codec, `0x12 0x20` = sha2-256 with a 32-byte digest. Encode the CID bytes as RFC 4648 base32, lowercase, no padding, prefixed with `b`.

The raw codec is deliberate: the CID is a direct function of the file hash and does not depend on UnixFS chunking, block size, or import flags.

## 6. Seed

`seed.json` is canonical JSON with:

| Field | Meaning |
|---|---|
| `spec` | `corebible/1` |
| `root` | manifest root |
| `manifest` | `{sha256, cid, path}` |
| `textRoot` | Merkle root over the 66 book leaves |
| `dictionary` | dictionary object from the manifest |
| `prior` | shared order-1 prior object from the manifest |
| `books` | published book entries (artifact, CID, leaf hash, structure) |
| `layers` | annotation and lexicon layers |
| `renderer` | renderer/codec file hashes |
| `gateways` | advisory gateway/mirror prefixes |
| `recovery` | plain-language verification instructions |

`seed.txt` is the same information in a human-readable form. The seed is intentionally small enough to print or paste into a message.

## 7. Verification algorithm

1. Read `manifest.json`; parse; compute `manifestRoot` and compare `root`.
2. Fetch the dictionary artifact; verify `artifact`; decompress; verify `sha256`; parse.
3. For each published book:
   1. fetch the shard; verify `artifact`;
   2. decode with the dictionary and `structure`;
   3. compute the leaf hash of the decoded canonical bytes; compare `sha256`;
   4. compare the shard header's leaf hash;
   5. optionally compare against the canonical source.
4. For each layer (annotation or lexicon): verify artifact and plaintext hashes, and the expected record/entry count.
5. Recompute `textRoot` from all 66 canonical book leaves and compare.
6. Refuse to render on any mismatch.

## 8. Versioning and agility

- `spec: "corebible/1"` covers this document, `CB-TEXT/1`, `CB-DICT/1`, `CB-BOOK/5`, `CB-LEXICON/1` and `CB-RELEASE/1`.
- Codec identifiers are separate fields so a future codec can be introduced without changing the text identity.
- Adding an annotation or lexicon layer changes the manifest root and layer hashes, not `textRoot`.
- Changing the canonical extraction changes leaf hashes and `textRoot`; that is a new edition and must be published as such.

## 9. Known values — BSB core

```
textRoot        d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
manifest root   f55bc70bb7164e9402beaedcb8041fd08132b377e3caa9fa085a52a8ce0261e3
manifest bytes  53694
canonical sha   b6cd26c83f0d0e3293febdadd6db8057eb9a056c5d7bd5827d91f4b2fbfe1a64
GEN leaf        9a09b970e2046cefada039d168eb1c4e7531821376271978e4774c556e24e6b8
GEN artifact    602c25a172d9f0cebe416a26c5a68e359aa54cf7523881e60173e2d33c07e689
GEN shard       38809 bytes
dictionary sha  14205f42115d153edc3cca0e472dabf00a7dbf7d61c496304d43cdbf89ab905b
dictionary gzip 83787eaf9587b81a40b0d9543e5d2e648941a88e733af6140b2ee7e70d3aeb44
prior sha       ad312c046029dafb16c71dc4dd7f17749c0aeb67d38fecf1fd2dbc68deb92254
prior gzip      91fbe05b2e2b94ee566e33fc97874422d388b80ef8ebf2aef6d2667cc5907ac6
lexicon sha     0c56279521bc48775f58d3c59ce6219586c57c40d1429b62b377d49141d9faaf
lexicon gzip    743c8f95c84a3bab779d960f582a3aa75104d8d9e82e784261fb3ce05ba0ede4
lexicon CID     bafkreiduhshzlsckhovxphmwb5mcuovhkecnrwpifz4eeyp3htqfxihn4q
```

BSB: 66 books / 1,189 chapters / 31,086 verses / 16 omitted / 843,300 tokens;
16,040 dictionary tokens; 2,048 prior contexts; 13,760 lexicon entries;
900 spacing exceptions.

## 10. Editions

`dist/editions.json` indexes the published editions. It currently contains one
entry: BSB at `/dist`. The renderer hides the edition selector when there is only
one edition.

The KJV is a legacy build: `npm run build:kjv` writes `dist/kjv/` so it cannot
overwrite the BSB core. It is not part of `dist/editions.json`.

`dist/release.json` is a separate signed attestation over the manifest,
`textRoot`, `rendererRoot`, dictionary/prior/source hashes and the public-key
fingerprint. It is not part of the manifest; see `spec/release.md`.

## 11. Legacy KJV

The legacy KJV build is not part of the default distribution. Its exact hashes
and sizes depend on the current codec version and whether a prior is built; do
not treat older KJV numbers as current. The KJV text remains subject to the UK
Crown considerations in `NOTICE.md`.
