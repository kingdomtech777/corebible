#!/usr/bin/env python3
"""Compare CB-TEXT/1 canonical output with an independent KJV digitization."""
import argparse
import re
import sys
from collections import Counter, defaultdict

ROMAN = {
    "I ": "1 ", "II ": "2 ", "III ": "3 ",
    "Revelation of John": "Revelation",
}
TO_USFM = {
    "Genesis": "GEN", "Exodus": "EXO", "Leviticus": "LEV", "Numbers": "NUM",
    "Deuteronomy": "DEU", "Joshua": "JOS", "Judges": "JDG", "Ruth": "RUT",
    "I Samuel": "1SA", "II Samuel": "2SA", "I Kings": "1KI", "II Kings": "2KI",
    "I Chronicles": "1CH", "II Chronicles": "2CH", "Ezra": "EZR", "Nehemiah": "NEH",
    "Esther": "EST", "Job": "JOB", "Psalms": "PSA", "Proverbs": "PRO",
    "Ecclesiastes": "ECC", "Song of Solomon": "SNG", "Isaiah": "ISA", "Jeremiah": "JER",
    "Lamentations": "LAM", "Ezekiel": "EZK", "Daniel": "DAN", "Hosea": "HOS",
    "Joel": "JOL", "Amos": "AMO", "Obadiah": "OBA", "Jonah": "JON", "Micah": "MIC",
    "Nahum": "NAM", "Habakkuk": "HAB", "Zephaniah": "ZEP", "Haggai": "HAG",
    "Zechariah": "ZEC", "Malachi": "MAL", "Matthew": "MAT", "Mark": "MRK",
    "Luke": "LUK", "John": "JHN", "Acts": "ACT", "Romans": "ROM",
    "I Corinthians": "1CO", "II Corinthians": "2CO", "Galatians": "GAL",
    "Ephesians": "EPH", "Philippians": "PHP", "Colossians": "COL",
    "I Thessalonians": "1TH", "II Thessalonians": "2TH", "I Timothy": "1TI",
    "II Timothy": "2TI", "Titus": "TIT", "Philemon": "PHM", "Hebrews": "HEB",
    "James": "JAS", "I Peter": "1PE", "II Peter": "2PE", "I John": "1JN",
    "II John": "2JN", "III John": "3JN", "Jude": "JUD",
    "Revelation of John": "REV",
}


def norm_words(s):
    s = s.lower().replace("\u2019", "'").replace("\u2018", "'")
    s = s.replace("\u2013", "-").replace("\u2014", "-")
    s = re.sub(r"[^a-z0-9' ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_exact(s):
    return re.sub(r"\s+", " ", s).strip()


def load_canonical(path):
    out = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            ref, text = line.rstrip("\n").split("\t", 1)
            book, cv = ref.split(" ", 1)
            c, v = cv.split(":")
            out[(book, int(c), int(v))] = text
    return out


def load_scrollmapper(path):
    out = {}
    book = None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if line.startswith("### "):
                name = line[4:].strip()
                if name not in TO_USFM:
                    sys.exit(f"unknown book header: {name}")
                book = TO_USFM[name]
            elif line.startswith("["):
                m = re.match(r"\[(\d+):(\d+)\]\s?(.*)", line)
                if not m:
                    continue
                c, v, text = int(m.group(1)), int(m.group(2)), m.group(3)
                out[(book, c, v)] = text
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("canonical", nargs="?", default="data/build/canonical.txt")
    ap.add_argument("reference", nargs="?", default="data/source/scrollmapper-kjv.txt")
    ap.add_argument("--show", type=int, default=10)
    args = ap.parse_args()

    a = load_canonical(args.canonical)
    b = load_scrollmapper(args.reference)
    print("canonical verses", len(a), "reference verses", len(b))

    missing_a = sorted(set(b) - set(a))
    missing_b = sorted(set(a) - set(b))
    print("missing from canonical", len(missing_a), missing_a[:5])
    print("missing from reference", len(missing_b), missing_b[:5])

    exact = word_equal = differing = 0
    diffs = []
    per_book = Counter()
    for key in sorted(set(a) & set(b)):
        ta, tb = a[key], b[key]
        if norm_exact(ta) == norm_exact(tb):
            exact += 1
        elif norm_words(ta) == norm_words(tb):
            word_equal += 1
        else:
            differing += 1
            per_book[key[0]] += 1
            if len(diffs) < args.show:
                diffs.append((key, ta, tb))

    print("exact", exact, "punctuation/case-only", word_equal, "substantive", differing)
    print("substantive by book", per_book.most_common(12))
    for key, ta, tb in diffs:
        print("\n", key)
        print("  CB:", ta)
        print("  REF:", tb)


if __name__ == "__main__":
    main()
