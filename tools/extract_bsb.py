#!/usr/bin/env python3
"""Extract a BSB USJ book into CoreBible canonical text + Strong's annotations.

BSB (Berean Standard Bible) was dedicated to the public domain on 30 April 2023.
The Strong's-tagged USJ release is CC0. This extractor keeps only verse text,
`w` Strong's spans, `add` supplied-word spans and `wj` words-of-Christ spans.
Headings, notes, footnote chars and references are excluded.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import unicodedata
import zipfile

BOOKS = {
    "GEN": "Genesis", "EXO": "Exodus", "LEV": "Leviticus", "NUM": "Numbers",
    "DEU": "Deuteronomy", "JOS": "Joshua", "JDG": "Judges", "RUT": "Ruth",
    "1SA": "1 Samuel", "2SA": "2 Samuel", "1KI": "1 Kings", "2KI": "2 Kings",
    "1CH": "1 Chronicles", "2CH": "2 Chronicles", "EZR": "Ezra", "NEH": "Nehemiah",
    "EST": "Esther", "JOB": "Job", "PSA": "Psalms", "PRO": "Proverbs",
    "ECC": "Ecclesiastes", "SNG": "Song of Solomon", "ISA": "Isaiah", "JER": "Jeremiah",
    "LAM": "Lamentations", "EZK": "Ezekiel", "DAN": "Daniel", "HOS": "Hosea",
    "JOL": "Joel", "AMO": "Amos", "OBA": "Obadiah", "JON": "Jonah", "MIC": "Micah",
    "NAM": "Nahum", "HAB": "Habakkuk", "ZEP": "Zephaniah", "HAG": "Haggai",
    "ZEC": "Zechariah", "MAL": "Malachi", "MAT": "Matthew", "MRK": "Mark",
    "LUK": "Luke", "JHN": "John", "ACT": "Acts", "ROM": "Romans", "1CO": "1 Corinthians",
    "2CO": "2 Corinthians", "GAL": "Galatians", "EPH": "Ephesians", "PHP": "Philippians",
    "COL": "Colossians", "1TH": "1 Thessalonians", "2TH": "2 Thessalonians",
    "1TI": "1 Timothy", "2TI": "2 Timothy", "TIT": "Titus", "PHM": "Philemon",
    "HEB": "Hebrews", "JAS": "James", "1PE": "1 Peter", "2PE": "2 Peter",
    "1JN": "1 John", "2JN": "2 John", "3JN": "3 John", "JUD": "Jude", "REV": "Revelation",
}

# Same tokenisation rule as src/codec/util.mjs.
TOKEN_RE = re.compile(
    r"[A-Za-z\u00c6\u00e6]+(?:['\u2019\-\u2013\u2014][A-Za-z\u00c6\u00e6]+)*|\d{1,3}(?:,\d{3})+|\d+|[^\sA-Za-z0-9]"
)
WS_RE = re.compile(r"[\s\u00a0]+")
SKIP_PARA = {"h", "toc1", "toc2", "toc3", "mt1", "mt2", "s1", "s2", "s3", "r", "sp", "b"}
SKIP_CHAR = {"ft", "fqa", "fr"}


class Verse:
    __slots__ = ("book", "name", "chapter", "number", "parts", "n", "w", "add", "red")

    def __init__(self, book, name, chapter, number):
        self.book = book
        self.name = name
        self.chapter = chapter
        self.number = number
        self.parts = []
        self.n = 0
        self.w = []
        self.add = []
        self.red = []

    def text(self, s):
        self.parts.append(s)
        self.n += len(s)

    def pos(self):
        return self.n


class Ctx:
    def __init__(self):
        self.book = None
        self.name = None
        self.chapter = 0
        self.verse = None
        self.verses = []
        self.skip = False


def text_of(node):
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "".join(text_of(x) for x in node)
    if isinstance(node, dict):
        return "".join(text_of(x) for x in node.get("content", []))
    return ""


def finish(verse, out):
    raw = "".join(verse.parts)
    text = WS_RE.sub(" ", raw).strip()
    if not text:
        sys.exit(f"empty verse {verse.book} {verse.chapter}:{verse.number}")
    if unicodedata.normalize("NFC", text) != text:
        sys.exit(f"non-NFC verse {verse.book} {verse.chapter}:{verse.number}")
    out.append((verse, text))


def walk(node, ctx, out):
    if isinstance(node, str):
        if ctx.verse is not None and not ctx.skip:
            ctx.verse.text(node)
        return
    if isinstance(node, list):
        for x in node:
            walk(x, ctx, out)
        return
    if not isinstance(node, dict):
        return

    typ = node.get("type")
    marker = node.get("marker")

    if typ == "book":
        ctx.book = node.get("code")
        ctx.name = BOOKS.get(ctx.book, ctx.book)
        return
    if typ == "chapter":
        if ctx.verse is not None:
            finish(ctx.verse, out)
            ctx.verse = None
        ctx.chapter = int(node.get("number", "0"))
        return
    if typ == "verse":
        if ctx.verse is not None:
            finish(ctx.verse, out)
        sid = node.get("sid", "")
        m = re.search(r"(\d+):(\d+)", sid)
        if m:
            ch, v = int(m.group(1)), int(m.group(2))
        else:
            ch, v = ctx.chapter, int(node.get("number", "0"))
        ctx.verse = Verse(ctx.book, ctx.name, ch, v)
        return
    if typ == "note" or typ == "ref":
        return
    if typ == "para":
        if marker in SKIP_PARA:
            return
        # USJ paragraphs are block boundaries; preserve a space between them.
        if ctx.verse is not None and not ctx.skip:
            ctx.verse.text(" ")
        walk(node.get("content", []), ctx, out)
        return
    if typ == "char":
        if marker in SKIP_CHAR:
            return
        if marker == "w":
            start = ctx.verse.pos() if ctx.verse is not None else 0
            walk(node.get("content", []), ctx, out)
            if ctx.verse is not None:
                strong = node.get("strong", "").strip()
                if strong:
                    lemma = " ".join(f"strong:{s}" for s in strong.split())
                    ctx.verse.w.append([start, ctx.verse.pos(), lemma, "", "", ""])
            return
        if marker == "add":
            start = ctx.verse.pos() if ctx.verse is not None else 0
            walk(node.get("content", []), ctx, out)
            if ctx.verse is not None:
                ctx.verse.add.append([start, ctx.verse.pos()])
            return
        if marker == "wj":
            start = ctx.verse.pos() if ctx.verse is not None else 0
            walk(node.get("content", []), ctx, out)
            if ctx.verse is not None:
                ctx.verse.red.append([start, ctx.verse.pos()])
            return
        walk(node.get("content", []), ctx, out)
        return
    walk(node.get("content", []), ctx, out)


def build_book(doc):
    ctx = Ctx()
    out = []
    walk(doc.get("content", []), ctx, out)
    if ctx.verse is not None:
        finish(ctx.verse, out)
    if not ctx.book:
        sys.exit("USJ file has no book marker")

    by_chapter = {}
    for verse, _ in out:
        by_chapter.setdefault(verse.chapter, []).append(verse.number)
    chapters = sorted(by_chapter)
    if chapters != list(range(1, len(chapters) + 1)):
        sys.exit(f"{ctx.book}: non-contiguous chapters {chapters[:5]}")
    structure = []
    omitted = []
    for ch in chapters:
        actual = set(by_chapter[ch])
        mx = max(actual)
        structure.append(mx)
        for v in range(1, mx + 1):
            if v not in actual:
                omitted.append([ch, v])

    canonical = []
    annotations = []
    for verse, text in out:
        tokens = [(m.group(0), m.start(), m.end()) for m in TOKEN_RE.finditer(text)]

        def to_span(start, end):
            if start == end:
                for i, (_, s, _) in enumerate(tokens):
                    if s >= start:
                        return i, i
                return len(tokens), len(tokens)
            first = last = None
            for i, (_, s, e) in enumerate(tokens):
                if e > start and s < end:
                    if first is None:
                        first = i
                    last = i
            if first is None:
                return len(tokens), len(tokens)
            return first, last + 1

        w_spans = [list(to_span(s, e)) + [lemma, morph, src, typ]
                   for s, e, lemma, morph, src, typ in verse.w]
        add_spans = [list(to_span(s, e)) for s, e in verse.add]
        red_spans = [list(to_span(s, e)) for s, e in verse.red]
        canonical.append(f"{verse.book} {verse.chapter}:{verse.number}\t{text}\n")
        annotations.append({
            "b": verse.book, "c": verse.chapter, "v": verse.number,
            "n": len(tokens), "w": w_spans, "add": add_spans, "red": red_spans, "par": [],
        })
    meta = {
        "usfm": ctx.book, "name": ctx.name, "chapters": len(structure),
        "verses": len(out), "structure": structure, "omitted": omitted,
    }
    return canonical, annotations, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default="data/source/bsb/BSB_strongs_usj.zip")
    ap.add_argument("--book", default="all",
                    help="USFM code, or 'all' for the complete BSB canon")
    ap.add_argument("--out-dir", default="data/build-bsb")
    args = ap.parse_args()

    with open(args.source, "rb") as f:
        source_bytes = f.read()
    source_sha = hashlib.sha256(source_bytes).hexdigest()
    z = zipfile.ZipFile(args.source)
    names = sorted(n for n in z.namelist() if n.endswith(".usj"))
    if args.book != "all":
        names = [n for n in names if args.book in n]
    if not names:
        sys.exit(f"no USJ file for {args.book}")

    canonical = []
    annotations = []
    books = []
    for name in names:
        doc = json.loads(z.read(name).decode("utf-8-sig"))
        c, a, meta = build_book(doc)
        canonical += c
        annotations += a
        books.append(meta)

    total_chapters = sum(b["chapters"] for b in books)
    total_verses = sum(b["verses"] for b in books)
    total_omitted = sum(len(b["omitted"]) for b in books)
    if args.book == "all":
        if len(books) != 66:
            sys.exit(f"expected 66 books, got {len(books)}")
        if total_chapters != 1189:
            sys.exit(f"expected 1189 chapters, got {total_chapters}")
        if total_verses != 31086:
            sys.exit(f"expected 31086 verses, got {total_verses}")

    canon_bytes = "".join(canonical).encode("utf-8")
    os.makedirs(args.out_dir, exist_ok=True)
    with open(os.path.join(args.out_dir, "canonical.txt"), "w", encoding="utf-8", newline="\n") as f:
        f.write("".join(canonical))
    with open(os.path.join(args.out_dir, "annotations.jsonl"), "w", encoding="utf-8", newline="\n") as f:
        for rec in annotations:
            f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
    with open(os.path.join(args.out_dir, "books.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(books, f, ensure_ascii=False, indent=2)
        f.write("\n")

    chars = {}
    for line in canonical:
        text = line.split("\t", 1)[1]
        for ch in text:
            if ord(ch) > 127:
                chars[ch] = chars.get(ch, 0) + 1
    report = {
        "edition": "BSB",
        "source": args.source,
        "source_sha256": source_sha,
        "usj_files": len(names),
        "book": args.book,
        "books": len(books),
        "chapters": total_chapters,
        "verses": total_verses,
        "omitted_verses": total_omitted,
        "tokens": sum(len(TOKEN_RE.findall(line.split("\t", 1)[1])) for line in canonical),
        "strong_spans": sum(len(a["w"]) for a in annotations),
        "add_spans": sum(len(a["add"]) for a in annotations),
        "red_spans": sum(len(a["red"]) for a in annotations),
        "canonical_sha256": hashlib.sha256(canon_bytes).hexdigest(),
        "canonical_bytes": len(canon_bytes),
        "non_ascii": chars,
    }
    with open(os.path.join(args.out_dir, "extract-report.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
