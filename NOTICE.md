# Third-party notices

CoreBible combines several layers with different sources and licences. The
manifest records the licence of each layer; this file records the attributions.

## Berean Standard Bible — core text and Strong's tagging

- Source: https://github.com/BSB-publishing/bsb2usfm
- Release: `v5.24`
- File: `BSB_strongs_usj.zip`
- SHA-256: `428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3`
- Licence: **CC0 1.0 / public domain**, dedicated on 30 April 2023. All uses
  are freely permitted, including commercial use and redistribution; no
  attribution is required. The “Berean” name is not used for modified texts.
- Modifications: CoreBible extracts verse text, `w` Strong's tags, `add`
  supplied-word spans and `wj` words-of-Christ spans; headings, notes, footnote
  chars and references are excluded. The text itself is not paraphrased or
  altered. It is encoded with `CB-BOOK/5` under spacing profile `bsb/1`.
- The release bundles other datasets (STEPBible lexicons, OSHB morphology, UBS
  versification) under their own CC BY / CC BY-SA terms. CoreBible's lexicon
  layers are built separately from the sources listed below.

## Release signing

The release attestation uses an ECDSA P-256 key. The demo public-key fingerprint
is `aff0101bca9b7ad18c568c745e7a64085be93d7bd100e575c51381da229405de`. The
private key is kept outside the repository in `keys/` and is not distributed.
For a public archive, generate a dedicated key, protect it offline, and publish
its fingerprint through a channel independent of the hosting site (DNS, HTTPS
well-known file, signed release notes or a printed seed).

## STEPBible TBESG — Greek lexicon layer

- Source: https://github.com/STEPBible/STEPBible-Data
- Commit: `5de0a47f35f0fc13dfe1430d104e5db8a4285f9c`
- File: `Lexicons/TBESG - Translators Brief lexicon of Extended Strongs for Greek - STEPBible.org CC BY.txt`
- SHA-256: `734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea`
- Licence: **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/)
- Attribution: “Data created by STEPBible.org based on work at Tyndale House
  Cambridge (CC BY 4.0).”
- Link: https://github.com/STEPBible/STEPBible-Data
- Modifications: CoreBible filters the lexicon to the Strong's numbers used by
  the whole BSB corpus, normalizes identifiers, selects the primary entry for
  each number, and converts the source markup to plain text. The result is a
  derived layer, not a copy of the STEPBible data file.

## Open Scriptures HebrewStrong — Hebrew lexicon layer

- Source: https://github.com/openscriptures/HebrewLexicon
- Commit: `21c9add13bc727d3a951361778e97e3ff7afd1ce`
- File: `HebrewStrong.xml`
- SHA-256: `a628f4f89f8bdaf2483fd3faf1abc8653cc6717758dfc9f24beb7571d9bdd0c4`
- Licence: **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/)
- Attribution: credit the **Open Scriptures Hebrew Bible Project**. The
  underlying Strong's Hebrew dictionary (1890) is public domain.
- Link: https://github.com/openscriptures/HebrewLexicon
- Modifications: CoreBible filters the dictionary to the Strong's numbers used
  by the whole BSB corpus, normalizes identifiers, selects the primary entry for
  each number, and converts the XML to plain text. The result is a derived
  layer.

The CC BY 4.0 licences permit sharing and adaptation with attribution. The
manifest records each source's licence, commit, hash, attribution and a
description of the modifications.

## Why TBESH is not used

STEPBible's TBESH (Hebrew) file is also published under CC BY 4.0, but its
header says the Meaning column is based on the **Abridged BDB by Online Bible,
© Larry Pierce**, and that “Permission should be gained from Online Bible before
these definitions are applied in any project.” A CC BY release cannot grant
rights the licensor may not hold in that abridged edition, so CoreBible uses
Open Scriptures' HebrewStrong instead. The underlying Strong's text is public
domain, and the Open Scriptures digitization is CC BY 4.0.

## Legacy KJV edition

The KJV is no longer the core. Its tooling remains, and its files are only built
by the legacy `npm run build:kjv` target under `dist/kjv/`.

- Source: https://gitlab.com/crosswire-bible-society/kjv
- Commit: `d490be7e34762deb2c76cb2c1306d4808e27890d`
- File: `kjv.osis.xml`
- SHA-256: `4bcbfe45722fca396adbeac9c81025bbb173cb1e30296da90864f0400cb0e3f5`
- Licence: the KJV text is public domain outside the United Kingdom. In the UK,
  rights in the Authorized Version are vested in the Crown and administered by
  the Crown's patentee (Cambridge University Press); permission is required to
  print, publish or import the complete AV there. The “2039” date sometimes
  quoted is a contested transitional cut-off, not a safe public-domain date.
- CrossWire's Strong's/morphology markup, italics and red-letter markup are GPL,
  with attribution to CrossWire Bible Society and its documented sources.

This is general information, not legal advice.

## Source bundle

`corebible-sources-v1.0.1.zip` redistributes the pinned BSB, STEPBible TBESG
and Open Scriptures HebrewStrong inputs so the archive can be rebuilt offline.
Their licences and attributions are those recorded above and repeated in the
bundle's `SOURCES.md`. The private signing key is not included.

## CoreBible code and specifications

- Code: MIT (`LICENSE`).
- Specifications and documentation: CC0 1.0 (`LICENSE-SPECS`).
- Scripture, annotation and lexicon layers: their own licences, above.
