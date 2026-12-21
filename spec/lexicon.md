# CB-LEXICON/1 — Strong's lexicon layer

The lexicon is an optional, separately hashed layer. It does not change the
canonical text, the book shards, or `textRoot`.

## 1. Sources

| Language | Source | Commit | SHA-256 | Licence |
|---|---|---|---|---|
| Greek | STEPBible TBESG | `5de0a47f35f0fc13dfe1430d104e5db8a4285f9c` | `734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea` | CC BY 4.0 |
| Hebrew | Open Scriptures HebrewStrong | `21c9add13bc727d3a951361778e97e3ff7afd1ce` | `a628f4f89f8bdaf2483fd3faf1abc8653cc6717758dfc9f24beb7571d9bdd0c4` | CC BY 4.0 |

Attributions:

- Greek: “Data created by STEPBible.org based on work at Tyndale House
  Cambridge (CC BY 4.0).” Source:
  https://github.com/STEPBible/STEPBible-Data
- Hebrew: credit the **Open Scriptures Hebrew Bible Project**. The underlying
  Strong's Hebrew dictionary (1890) is public domain. Source:
  https://github.com/openscriptures/HebrewLexicon

The full notices, including a description of changes, are in `NOTICE.md` and in
the manifest's `layers.lexicon.sources` object.

## 2. Why not TBESH

STEPBible's TBESH (Hebrew) file is also CC BY 4.0, but its header says the
Meaning column is based on the **Abridged BDB by Online Bible, © Larry Pierce**,
and “Permission should be gained from Online Bible before these definitions are
applied in any project.” A CC BY release cannot grant rights the licensor may
not hold in that abridged edition. CoreBible therefore uses Open Scriptures'
HebrewStrong for Hebrew definitions and does not use TBESH's Meaning column.

## 3. Filtering and changes

`tools/build_lexicon.py`:

1. reads the TBESG TSV and the HebrewStrong XML;
2. normalizes identifiers (`G0025` → `G25`, `H07225` → `H7225`, suffix letters
   dropped for lookup);
3. selects the primary row/entry for each identifier (exact Strong's entry
   first, then the closest variant);
4. keeps only the Strong's numbers used by the whole 66-book corpus
   (`--books all`; a comma-separated list is also accepted);
5. converts markup to plain text: TBESG HTML-like tags are stripped and
   `<BR>`/`<lb>` become newlines; HebrewStrong XML is flattened to text;
6. writes a sorted, compact JSON object.

Current BSB coverage: **5,297 Greek + 8,463 Hebrew = 13,760 entries**, with zero
missing numbers. The legacy KJV layer covers 5,411 + 8,664 = 14,075 entries.

This is a **derived, filtered layer**, not a copy of the source files. The
CC BY 4.0 attribution and modification note satisfy the licence's attribution
requirement.

## 4. Format

Canonical JSON:

```json
{
  "sources": {
    "grc": {
      "name": "STEPBible TBESG",
      "commit": "5de0a47f…",
      "url": "https://…",
      "sha256": "734a5b64…",
      "license": "CC BY 4.0",
      "attribution": "Data created by STEPBible.org …",
      "modifications": "Filtered to …"
    },
    "hbo": {
      "name": "Open Scriptures HebrewStrong",
      "commit": "21c9add1…",
      "url": "https://…",
      "sha256": "a628f4f8…",
      "license": "CC BY 4.0",
      "attribution": "Strong's Hebrew dictionary digitization by …",
      "modifications": "Filtered to …"
    }
  },
  "books": "all",
  "attribution": "Greek and Hebrew attributions joined for display",
  "entries": {
    "G3972": {
      "strong": "G3972",
      "lemma": "Παῦλος",
      "translit": "Paulos",
      "pron": "",
      "pos": "N:N-M-P",
      "gloss": "Paul",
      "definition": "Παῦλος, -ου, ὁ (Lat. Paulus), …",
      "source": "STEPBible TBESG",
      "license": "CC BY 4.0"
    },
    "H7225": {
      "strong": "H7225",
      "lemma": "רֵאשִׁית",
      "translit": "rêʼshîyth",
      "pron": "ray-sheeth'",
      "pos": "n-f",
      "gloss": "first",
      "definition": "from the same as 7218; the first, …",
      "source": "Open Scriptures HebrewStrong",
      "license": "CC BY 4.0"
    }
  },
  "missing": {"grc": [], "hbo": []}
}
```

- Keys are normalized Strong's identifiers (`G`/`H` + digits, no leading
  zeros); `entries` is sorted by key and passed through canonical JSON.
- Each entry carries its own `source` and `license`, so the renderer can show
  the correct credit.
- `missing` lists used numbers with no source entry; the current build has zero.

## 5. Published artifact

`dist/layers/lexicon.json.gz` is the gzip of the canonical JSON. The manifest
records:

```json
{
  "codec": "lexicon/1",
  "source": "STEPBible TBESG + Open Scriptures HebrewStrong",
  "license": "CC BY 4.0",
  "entries": 13760,
  "artifact": "<sha256 of gzip>",
  "artifactBytes": 1325557,
  "sha256": "<sha256 of plaintext>",
  "bytes": 5288147,
  "cid": "bafkrei…",
  "sources": { "grc": {…}, "hbo": {…} }
}
```

The renderer fetches the layer lazily on the first Strong's click, verifies the
artifact and plaintext hashes, parses it, and only then displays definitions.
A missing or invalid lexicon layer never prevents the verified scripture text
from rendering; it only disables the definitions section.

## 6. Size and editions

The full Greek+Hebrew layer is larger than the text archive. It is optional and
lazy-loaded. A future `gloss-only` variant could be much smaller; the current
layer prioritizes complete definitions.

The BSB core uses the full 13,760-entry layer (5,288,147 bytes raw /
1,325,557 bytes gzip). The legacy KJV edition has its own 14,075-entry layer
(5,399,573 bytes raw / 1,346,512 bytes gzip). The sources, entry schema and
verification rules are identical; only the selected Strong's numbers differ.
