# CB-TEXT/1 — canonical text

> **Core edition:** BSB (see §11). Sections 1–10 describe the legacy KJV extraction profile; the codec, line format and hashing are shared.

This spec defines the bytes that CoreBible hashes. A different extraction that produces different bytes is a different edition, even if the reading is similar.

## 1. Source

| Field | Value |
|---|---|
| Repository | `https://gitlab.com/crosswire-bible-society/kjv` |
| Commit | `d490be7e34762deb2c76cb2c1306d4808e27890d` |
| File | `kjv.osis.xml` |
| SHA-256 | `4bcbfe45722fca396adbeac9c81025bbb173cb1e30296da90864f0400cb0e3f5` |
| Edition | 1769 Oxford / Blayney |
| Markup | OSIS |

`tools/fetch_source.py` downloads this exact file and refuses to continue if the hash differs.

## 2. Extraction

The OSIS file uses milestone verses:

```xml
<verse osisID="Phlm.1.1" sID="Phlm.1.1"/>
<w lemma="strong:G3972">Paul</w> …
<verse eID="Phlm.1.1"/>
```

A single red-letter `<q who="Jesus">` can wrap many verses, so extraction **must walk the document in order**, not iterate chapter children. A valid implementation:

1. Walk each `<chapter>` recursively in document order.
2. On `<verse sID=…>`, start a verse; on `<verse eID=…>`, finish it.
3. While a verse is active, collect text from every element except the excluded tags below.
4. Track `<q>` depth so a verse that starts inside a red-letter block begins with the correct red state; close the red span at the verse end.
5. A `<title type="psalm" canonical="true">` before verse 1 is buffered and prepended to that verse, followed by one space.

## 3. Included and excluded markup

**Included**

- `<w>` text (Strong's phrases);
- `<transChange type="added">` text (kept inline; also an italic annotation);
- `<divineName>`, `<foreign>`, and ordinary nested text;
- psalm superscriptions (`<title type="psalm" canonical="true">`).

**Excluded**

- `<note>`, `<rdg>` — apparatus;
- `<title type="chapter">`, `<title type="main">` — headings;
- `<catchWord>` — page catchwords;
- `<title type="acrostic">` — Psalm 119 section headings such as “ALEPH.”;
- `<div type="colophon">` — NT subscription colophons.

The exclusions are recorded in the manifest and can become future layers without changing `textRoot`.

## 4. Normalization

- UTF-8, LF (`\n`), no BOM.
- Collapse every run of Unicode whitespace to one ASCII space; trim verse edges.
- Assert NFC; do not silently transform.
- Preserve case and punctuation exactly.

## 5. Line format

```
<USFM> <chapter>:<verse>\t<text>\n
```

- `USFM` is the three-letter code (`GEN`, `PHM`, `JHN`, …).
- Chapter and verse are decimal integers without leading zeros.
- The text is the normalized verse reading.
- Books appear in canonical order; verses appear in canonical order.

Example:

```
PHM 1:1	Paul, a prisoner of Jesus Christ, and Timothy our brother, unto Philemon our dearly beloved, and fellowlabourer,
```

## 6. Tokenization

The Python extractor and the JavaScript codec use the same rule:

```
[A-Za-zÆæ]+(?:['’\-–—][A-Za-zÆæ]+)* | \d+ | [^\sA-Za-z0-9]
```

- Internal apostrophes, hyphens, en dashes and em dashes join compounds.
- Every other non-space, non-alphanumeric character is one punctuation token.
- `Æ`/`æ` are letters.
- Tokens are used for the dictionary and codec; the canonical line remains the readable text above.

## 7. Spacing reconstruction

No space before:

```
. , ; : ! ? ) ] } ’ ” —
```

No space after:

```
( [ { ‘ “
```

Otherwise one space. This rule reproduced all 31,102 canonical verses exactly. The encoder verifies it per verse and aborts if it fails.

## 8. Counts and hashes

| Measurement | Value |
|---|---|
| Books / chapters / verses | 66 / 1,189 / 31,102 |
| Canonical bytes | 4,439,557 |
| Tokens | 914,859 |
| Distinct tokens | 13,748 |
| `sha256(canonical.txt)` | `b4514028bf04e48dc7f5354b807a0f7197644f35c97835d2120c11f297aaa598` |
| `textRoot` | `f7b5d31bd6c6e12c9e1e156f93b43a724d1c99997e5d072141fb3bf47caf17c5` |

`textRoot` is computed by `spec/manifest.md` §3 over per-book leaf hashes, not by hashing the concatenated file.

## 9. Independent cross-check

`tools/compare.py` compares the extraction with the scrollmapper KJV digitization:

- 31,066 / 31,102 verses are exact after whitespace normalization;
- 36 differ: 14 NT subscription colophons and 22 Psalm 119 acrostic headings, both intentionally excluded above.

Any new extraction must keep this result or explain every new difference.

## 10. Validation invariants

A build must fail if any of these is false:

- 66 books, 1,189 chapters, 31,102 verses;
- every verse non-empty and NFC;
- every book's verse count matches its `structure` array;
- every token is in the shared dictionary;
- tokenizing and re-rendering with the spacing rule returns the exact verse text;
- the decoded shard reproduces the canonical book bytes exactly.

## 11. BSB edition profile

The BSB edition uses the same `CB-TEXT/1` line format, tokenizer, spacing
profiles and hashing, but a different extraction profile:

- source: `BSB_strongs_usj.zip` v5.24 (CC0/public domain), file SHA-256
  `428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3`;
- walk the USJ content in document order;
- keep verse text, `w` Strong's spans, `add` supplied-word spans and `wj`
  words-of-Christ spans;
- exclude `note`, `ref`, headings (`h`, `toc*`, `mt1`, `s1`, `s2`, `s3`, `r`,
  `d`), footnote characters (`ft`, `fqa`, `fr`) and non-verse paragraph
  headers;
- treat each `para` block as a space boundary;
- take chapter/verse numbers from the `chapter`/`verse` markers (`sid`) and the
  per-chapter verse structure from the USJ.

The BSB text has its own `textRoot`; it does not share the KJV Merkle root.

BSB core counts: 66 books / 1,189 chapters / 31,086 verses / 16 omitted /
843,300 tokens; canonical bytes 4,176,402;
`sha256(canonical.txt)` `b6cd26c83f0d0e3293febdadd6db8057eb9a056c5d7bd5827d91f4b2fbfe1a64`;
`textRoot` `d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539`.
