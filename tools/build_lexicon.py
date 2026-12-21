#!/usr/bin/env python3
"""Build the CC BY 4.0 Strong's lexicon layer.

Greek: STEPBible TBESG (CC BY 4.0), created by STEPBible.org based on work at
Tyndale House Cambridge.

Hebrew: Open Scriptures HebrewStrong.xml (CC BY 4.0), credit the Open
Scriptures Hebrew Bible Project; the underlying Strong's Hebrew dictionary is
public domain.

TBESH (STEPBible's Hebrew brief lexicon) is deliberately not used: its
"Meaning" column is the Abridged BDB by Larry Pierce / Online Bible, and its
header asks for permission from Online Bible before those definitions are used.
Open Scriptures' HebrewStrong is a clean CC BY 4.0 alternative keyed directly
by Strong's number.
"""
import argparse
import hashlib
import html
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

GREEK_COMMIT = "5de0a47f35f0fc13dfe1430d104e5db8a4285f9c"
GREEK_URL = (
    "https://raw.githubusercontent.com/STEPBible/STEPBible-Data/"
    f"{GREEK_COMMIT}/Lexicons/"
    "TBESG%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs%20for%20Greek%20-%20STEPBible.org%20CC%20BY.txt"
)
GREEK_SHA = "734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea"
GREEK_ATTRIBUTION = (
    "Data created by STEPBible.org based on work at Tyndale House Cambridge "
    "(CC BY 4.0, https://creativecommons.org/licenses/by/4.0/). "
    "Source: https://github.com/STEPBible/STEPBible-Data"
)

HEBREW_COMMIT = "21c9add13bc727d3a951361778e97e3ff7afd1ce"
HEBREW_URL = (
    "https://raw.githubusercontent.com/openscriptures/HebrewLexicon/"
    f"{HEBREW_COMMIT}/HebrewStrong.xml"
)
HEBREW_ATTRIBUTION = (
    "Strong's Hebrew dictionary digitization by the Open Scriptures Hebrew "
    "Bible Project (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/); "
    "the underlying Strong's text is public domain. "
    "Source: https://github.com/openscriptures/HebrewLexicon"
)
NS = "{http://openscriptures.github.com/morphhb/namespace}"
STRONG_RE = re.compile(r"([GH])0*(\d+)[A-Za-z]?")


def normalize_strong(value):
    m = STRONG_RE.fullmatch(value.strip())
    if not m:
        return None
    return f"{m.group(1)}{int(m.group(2))}"


def clean(text):
    text = html.unescape(text or "")
    text = text.replace("\r", "").replace("\u00a0", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def clean_definition(text):
    text = html.unescape(text or "")
    text = re.sub(r"<\s*(?:BR|br|lb)\s*/?\s*>", "\n", text)
    text = re.sub(r"<[^>]*>", "", text)
    text = text.replace("\r", "").replace("\u00a0", " ")
    text = text.replace("__", "").replace("_", "")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def used_numbers(annotation_path, books):
    used = {"G": set(), "H": set()}
    with open(annotation_path, encoding="utf-8") as f:
        for line in f:
            rec = json.loads(line)
            if books != "all" and rec["b"] not in books:
                continue
            for w in rec.get("w", []):
                for part in w[2].split():
                    if part.startswith("strong:"):
                        key = normalize_strong(part[7:])
                        if key:
                            used[key[0]].add(key)
    return used


def parse_tbesg(path):
    entries = {}
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 8 or not re.match(r"^G\d", parts[0]):
                continue
            base = normalize_strong(parts[0])
            if not base:
                continue
            exact = normalize_strong(parts[2]) if parts[2] else None
            if exact == base:
                rank = 0
            elif parts[1].startswith(parts[0] + " ="):
                rank = 1
            elif parts[2].startswith(parts[0]):
                rank = 2
            else:
                rank = 3
            entry = {
                "strong": base,
                "lemma": parts[3].strip(),
                "translit": parts[4].strip(),
                "pron": "",
                "pos": parts[5].strip(),
                "gloss": parts[6].strip(),
                "definition": clean_definition("\t".join(parts[7:])),
                "source": "STEPBible TBESG",
                "license": "CC BY 4.0",
            }
            prev = entries.get(base)
            if prev is None or rank < prev[0]:
                entries[base] = (rank, entry)
    return {k: v[1] for k, v in entries.items()}


def text_of(elem):
    if elem is None:
        return ""
    return clean("".join(elem.itertext()))


def parse_hebrewstrong(path):
    root = ET.parse(path).getroot()
    entries = {}
    for elem in root.findall(NS + "entry"):
        raw_id = elem.get("id", "")
        base = normalize_strong(raw_id)
        if not base or not base.startswith("H"):
            continue
        w = elem.find(NS + "w")
        meaning_el = elem.find(NS + "meaning")
        meaning = text_of(meaning_el)
        usage = text_of(elem.find(NS + "usage"))
        source = text_of(elem.find(NS + "source"))
        gloss = ""
        if meaning_el is not None:
            first_def = next(meaning_el.iter(NS + "def"), None)
            if first_def is not None:
                gloss = text_of(first_def)
        if not gloss and meaning:
            gloss = re.split(r"[.;]", meaning, maxsplit=1)[0].strip()
        definition = "\n".join(p for p in (source, meaning, f"Usage: {usage}" if usage else "") if p)
        entry = {
            "strong": base,
            "lemma": text_of(w),
            "translit": w.get("xlit", "") if w is not None else "",
            "pron": w.get("pron", "") if w is not None else "",
            "pos": w.get("pos", "") if w is not None else "",
            "gloss": gloss,
            "definition": clean_definition(definition),
            "source": "Open Scriptures HebrewStrong",
            "license": "CC BY 4.0",
        }
        # Prefer an exact base id (H1) over a homograph suffix (H1a).
        rank = 0 if raw_id == base else 1
        prev = entries.get(base)
        if prev is None or rank < prev[0]:
            entries[base] = (rank, entry)
    return {k: v[1] for k, v in entries.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--greek-source", default="data/source/tbesg.txt")
    ap.add_argument("--hebrew-source", default="data/source/hebrewstrong.xml")
    ap.add_argument("--annotations", default="data/build/annotations.jsonl")
    ap.add_argument("--out", default="data/build/lexicon.json")
    ap.add_argument("--books", default="all",
                    help="comma-separated USFM codes, or 'all'")
    ap.add_argument("--no-hebrew", action="store_true")
    args = ap.parse_args()

    with open(args.greek_source, "rb") as f:
        greek_bytes = f.read()
    greek_sha = hashlib.sha256(greek_bytes).hexdigest()
    if greek_sha != GREEK_SHA:
        sys.exit(f"TBESG sha256 {greek_sha} != pinned {GREEK_SHA}")

    hebrew_sha = None
    if not args.no_hebrew:
        with open(args.hebrew_source, "rb") as f:
            hebrew_bytes = f.read()
        hebrew_sha = hashlib.sha256(hebrew_bytes).hexdigest()

    books = "all" if args.books == "all" else set(args.books.split(","))
    used = used_numbers(args.annotations, books)
    greek = parse_tbesg(args.greek_source)
    hebrew = {} if args.no_hebrew else parse_hebrewstrong(args.hebrew_source)

    selected = {}
    for key in sorted(used["G"]):
        if key in greek:
            selected[key] = greek[key]
    for key in sorted(used["H"]):
        if key in hebrew:
            selected[key] = hebrew[key]

    missing = {
        "grc": sorted(used["G"] - set(selected)),
        "hbo": sorted(used["H"] - set(selected)),
    }
    sources = {
        "grc": {
            "name": "STEPBible TBESG",
            "commit": GREEK_COMMIT,
            "url": GREEK_URL,
            "sha256": greek_sha,
            "license": "CC BY 4.0",
            "attribution": GREEK_ATTRIBUTION,
            "modifications": (
                "Filtered to Strong's numbers used in the selected books; the "
                "source markup was converted to plain text. Derived layer, not "
                "a copy of the STEPBible data file."
            ),
        },
    }
    if not args.no_hebrew:
        sources["hbo"] = {
            "name": "Open Scriptures HebrewStrong",
            "commit": HEBREW_COMMIT,
            "url": HEBREW_URL,
            "sha256": hebrew_sha,
            "license": "CC BY 4.0",
            "attribution": HEBREW_ATTRIBUTION,
            "modifications": (
                "Filtered to Strong's numbers used in the selected books; XML "
                "converted to plain text. Derived layer."
            ),
        }

    out = {
        "sources": sources,
        "books": args.books,
        "entries": selected,
        "missing": missing,
        "attribution": " | ".join(s["attribution"] for s in sources.values()),
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print(json.dumps({
        "greek_sha256": greek_sha,
        "hebrew_sha256": hebrew_sha,
        "used_greek": len(used["G"]),
        "used_hebrew": len(used["H"]),
        "entries": len(selected),
        "missing_greek": len(missing["grc"]),
        "missing_hebrew": len(missing["hbo"]),
        "missing_sample": (missing["grc"][:5], missing["hbo"][:5]),
        "bytes": os.path.getsize(args.out),
    }, indent=2))


if __name__ == "__main__":
    main()
