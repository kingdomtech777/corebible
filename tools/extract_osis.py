#!/usr/bin/env python3
"""Extract the CrossWire KJV OSIS file into CoreBible canonical text.

CB-TEXT/1 (see spec/canonical-text.md):
  * one verse per line:  <USFM> <chapter>:<verse> \t <text>
  * text is the KJV reading, whitespace collapsed to single spaces
  * translator-supplied words (OSIS transChange) stay in the text and are
    recorded as an annotation span
  * notes, chapter headings, catchwords and variant readings are excluded

Also emits annotation spans (Strong's/morphology, added words, red letter,
paragraph marks) keyed by verse and token index for the renderer layers.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter

NS = "{http://www.bibletechnologies.net/2003/OSIS/namespace}"

# OSIS book id -> (USFM code, display name)
BOOKS = [
    ("Gen", "GEN", "Genesis"), ("Exod", "EXO", "Exodus"), ("Lev", "LEV", "Leviticus"),
    ("Num", "NUM", "Numbers"), ("Deut", "DEU", "Deuteronomy"), ("Josh", "JOS", "Joshua"),
    ("Judg", "JDG", "Judges"), ("Ruth", "RUT", "Ruth"), ("1Sam", "1SA", "1 Samuel"),
    ("2Sam", "2SA", "2 Samuel"), ("1Kgs", "1KI", "1 Kings"), ("2Kgs", "2KI", "2 Kings"),
    ("1Chr", "1CH", "1 Chronicles"), ("2Chr", "2CH", "2 Chronicles"), ("Ezra", "EZR", "Ezra"),
    ("Neh", "NEH", "Nehemiah"), ("Esth", "EST", "Esther"), ("Job", "JOB", "Job"),
    ("Ps", "PSA", "Psalms"), ("Prov", "PRO", "Proverbs"), ("Eccl", "ECC", "Ecclesiastes"),
    ("Song", "SNG", "Song of Solomon"), ("Isa", "ISA", "Isaiah"), ("Jer", "JER", "Jeremiah"),
    ("Lam", "LAM", "Lamentations"), ("Ezek", "EZK", "Ezekiel"), ("Dan", "DAN", "Daniel"),
    ("Hos", "HOS", "Hosea"), ("Joel", "JOL", "Joel"), ("Amos", "AMO", "Amos"),
    ("Obad", "OBA", "Obadiah"), ("Jonah", "JON", "Jonah"), ("Mic", "MIC", "Micah"),
    ("Nah", "NAM", "Nahum"), ("Hab", "HAB", "Habakkuk"), ("Zeph", "ZEP", "Zephaniah"),
    ("Hag", "HAG", "Haggai"), ("Zech", "ZEC", "Zechariah"), ("Mal", "MAL", "Malachi"),
    ("Matt", "MAT", "Matthew"), ("Mark", "MRK", "Mark"), ("Luke", "LUK", "Luke"),
    ("John", "JHN", "John"), ("Acts", "ACT", "Acts"), ("Rom", "ROM", "Romans"),
    ("1Cor", "1CO", "1 Corinthians"), ("2Cor", "2CO", "2 Corinthians"), ("Gal", "GAL", "Galatians"),
    ("Eph", "EPH", "Ephesians"), ("Phil", "PHP", "Philippians"), ("Col", "COL", "Colossians"),
    ("1Thess", "1TH", "1 Thessalonians"), ("2Thess", "2TH", "2 Thessalonians"),
    ("1Tim", "1TI", "1 Timothy"), ("2Tim", "2TI", "2 Timothy"), ("Titus", "TIT", "Titus"),
    ("Phlm", "PHM", "Philemon"), ("Heb", "HEB", "Hebrews"), ("Jas", "JAS", "James"),
    ("1Pet", "1PE", "1 Peter"), ("2Pet", "2PE", "2 Peter"), ("1John", "1JN", "1 John"),
    ("2John", "2JN", "2 John"), ("3John", "3JN", "3 John"), ("Jude", "JUD", "Jude"),
    ("Rev", "REV", "Revelation"),
]
OSIS_TO_BOOK = {o: (u, n) for o, u, n in BOOKS}

EXCLUDE = {
    "note", "title", "catchWord", "rdg", "revisionDesc", "header", "work",
    "refSystem", "abbr", "colophon",
}

# Same tokenisation rule is implemented in src/codec/util.mjs.
# En/em dashes join compounds (Beth–el), and the Æ ligature is a letter.
TOKEN_RE = re.compile(
    r"[A-Za-z\u00c6\u00e6]+(?:['\u2019\-\u2013\u2014][A-Za-z\u00c6\u00e6]+)*|\d{1,3}(?:,\d{3})+|\d+|[^\sA-Za-z0-9]"
)
WS_RE = re.compile(r"[\s\u00a0]+")


def local(tag):
    return tag.rsplit("}", 1)[-1]


class Verse:
    __slots__ = ("book", "name", "chapter", "number", "parts", "n", "w", "add", "red", "par")

    def __init__(self, book, name, chapter, number):
        self.book = book
        self.name = name
        self.chapter = chapter
        self.number = number
        self.parts = []
        self.n = 0
        self.w = []       # [raw_start, raw_end, lemma, morph, src, type]
        self.add = []     # [raw_start, raw_end]
        self.red = []     # [raw_start, raw_end]
        self.par = []     # raw position

    def text(self, s):
        self.parts.append(s)
        self.n += len(s)

    def pos(self):
        return self.n


class State:
    def __init__(self):
        self.verse = None
        self.red_depth = 0
        self.red_start = None
        self.pending_title = None


class Extractor:
    def __init__(self):
        self.canonical = []
        self.annotations = []
        self.book_meta = []
        self.stats = Counter()
        self.non_ascii = Counter()
        self.punctuation = Counter()
        self.tokens_seen = set()
        self.verse_counts = Counter()

    def run(self, source):
        root = ET.parse(source).getroot()
        osis = root.find(NS + "osisText")
        if osis is None:
            sys.exit("not an OSIS file")

        seen_books = []
        for div in osis.iter(NS + "div"):
            if div.get("type") != "book":
                continue
            osis_id = div.get("osisID")
            if osis_id not in OSIS_TO_BOOK:
                sys.exit(f"unknown OSIS book id: {osis_id}")
            usfm, display = OSIS_TO_BOOK[osis_id]
            seen_books.append(usfm)
            chapters = div.findall(NS + "chapter")
            structure = []
            for chapter in chapters:
                before = self.stats["verses"]
                self.walk_chapter(chapter, usfm, display)
                structure.append(self.stats["verses"] - before)
            self.book_meta.append({
                "usfm": usfm,
                "name": display,
                "osis": osis_id,
                "chapters": len(chapters),
                "verses": sum(structure),
                "structure": structure,
            })

        if len(seen_books) != 66:
            sys.exit(f"expected 66 books, got {len(seen_books)}")
        if len(seen_books) != len(set(seen_books)):
            sys.exit("duplicate book")
        total_chapters = sum(b["chapters"] for b in self.book_meta)
        if total_chapters != 1189:
            sys.exit(f"expected 1189 chapters, got {total_chapters}")
        if self.stats["verses"] != 31102:
            sys.exit(f"expected 31102 verses, got {self.stats['verses']}")

    def walk_chapter(self, chapter, usfm, display):
        chapter_id = chapter.get("osisID", "")
        try:
            chapter_num = int(chapter_id.rsplit(".", 1)[-1])
        except ValueError:
            sys.exit(f"bad chapter id: {chapter_id}")
        state = State()
        for child in chapter:
            # Psalm superscriptions are canonical text, but CrossWire encodes
            # them as titles before verse 1. Buffer one and prepend it to the
            # next verse.
            if (local(child.tag) == "title"
                    and child.get("type") == "psalm"
                    and child.get("canonical") == "true"):
                state.pending_title = self.collect_plain(child)
                continue
            self.walk_node(child, state, usfm, display, chapter_num)
            if state.verse is not None and child.tail:
                state.verse.text(child.tail)
        if state.verse is not None:
            sys.exit(f"unterminated verse in {chapter_id}")

    def collect_plain(self, elem):
        """Collect text/spans from a title-like element into a throwaway Verse."""
        tmp = Verse("", "", 0, 0)
        if elem.text:
            tmp.text(elem.text)
        for child in elem:
            self.collect_plain_node(child, tmp)
            if child.tail:
                tmp.text(child.tail)
        return tmp

    def collect_plain_node(self, elem, verse):
        tag = local(elem.tag)
        if tag in EXCLUDE:
            return
        w_start = verse.pos() if tag == "w" else None
        add_start = verse.pos() if tag == "transChange" else None
        if elem.text:
            verse.text(elem.text)
        for child in elem:
            self.collect_plain_node(child, verse)
            if child.tail:
                verse.text(child.tail)
        if tag == "w":
            verse.w.append([w_start, verse.pos(), elem.get("lemma", ""),
                            elem.get("morph", ""), elem.get("src", ""), elem.get("type", "")])
        if tag == "transChange":
            verse.add.append([add_start, verse.pos()])

    def walk_node(self, elem, state, usfm, display, chapter_num):
        tag = local(elem.tag)

        if tag == "verse":
            if elem.get("sID"):
                if state.verse is not None:
                    sys.exit(f"nested verse start: {elem.get('osisID')}")
                ref = elem.get("osisID", "")
                try:
                    verse_num = int(ref.rsplit(".", 1)[-1])
                except ValueError:
                    sys.exit(f"bad verse id: {ref}")
                state.verse = Verse(usfm, display, chapter_num, verse_num)
                if state.pending_title is not None:
                    prefix = WS_RE.sub(" ", "".join(state.pending_title.parts)).strip()
                    if prefix:
                        state.verse.text(prefix + " ")
                    state.pending_title = None
                if state.red_depth:
                    state.red_start = 0
                return
            if elem.get("eID"):
                if state.verse is None:
                    sys.exit(f"verse end without start: {elem.get('eID')}")
                if state.red_start is not None:
                    state.verse.red.append([state.red_start, state.verse.pos()])
                    state.red_start = None
                self.finish_verse(state.verse)
                state.verse = None
                return

        if tag in EXCLUDE:
            return

        if state.verse is None:
            # Not inside a verse. Still track q nesting so a verse that starts
            # inside a red-letter block begins with the correct state.
            if tag == "q":
                state.red_depth += 1
            for child in elem:
                self.walk_node(child, state, usfm, display, chapter_num)
                if state.verse is not None and child.tail:
                    state.verse.text(child.tail)
            if tag == "q":
                state.red_depth -= 1
            return

        verse = state.verse

        if tag == "milestone":
            if elem.get("type") == "x-p" or elem.get("marker") == "\u00b6":
                verse.par.append(verse.pos())
            return

        if tag == "q":
            # A q block can span many verses, so always route text through the
            # current state.verse rather than a cached one.
            if state.red_depth == 0 and state.verse is not None:
                state.red_start = state.verse.pos()
            state.red_depth += 1
            if elem.text and state.verse is not None:
                state.verse.text(elem.text)
            for child in elem:
                self.walk_node(child, state, usfm, display, chapter_num)
                if state.verse is not None and child.tail:
                    state.verse.text(child.tail)
            state.red_depth -= 1
            if state.red_depth == 0 and state.red_start is not None and state.verse is not None:
                state.verse.red.append([state.red_start, state.verse.pos()])
                state.red_start = None
            return

        w_start = verse.pos() if tag == "w" else None
        add_start = verse.pos() if tag == "transChange" else None

        if elem.text:
            verse.text(elem.text)
        for child in elem:
            self.walk_node(child, state, usfm, display, chapter_num)
            if child.tail:
                verse.text(child.tail)

        if tag == "w":
            verse.w.append([
                w_start, verse.pos(),
                elem.get("lemma", ""), elem.get("morph", ""),
                elem.get("src", ""), elem.get("type", ""),
            ])
        if tag == "transChange":
            verse.add.append([add_start, verse.pos()])

    def finish_verse(self, verse):
        raw = "".join(verse.parts)
        text = WS_RE.sub(" ", raw).strip()
        if not text:
            sys.exit(f"empty verse {verse.book} {verse.chapter}:{verse.number}")
        if unicodedata.normalize("NFC", text) != text:
            sys.exit(f"non-NFC text at {verse.book} {verse.chapter}:{verse.number}")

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
                for i, (_, s, _) in enumerate(tokens):
                    if s >= start:
                        return i, i
                return len(tokens), len(tokens)
            return first, last + 1

        self.stats["verses"] += 1
        self.stats["tokens"] += len(tokens)
        for tok, _, _ in tokens:
            if tok in ".,;:!?()[]{}'\"-":
                self.punctuation[tok] += 1
        for ch in text:
            if ord(ch) > 127:
                self.non_ascii[ch] += 1
        self.tokens_seen.update(t for t, _, _ in tokens)

        w_spans = []
        for start, end, lemma, morph, src, typ in verse.w:
            ts, te = to_span(start, end)
            if ts == te:
                self.stats["empty_strong_spans"] += 1
            else:
                self.stats["strong_spans"] += 1
            w_spans.append([ts, te, lemma, morph, src, typ])
        add_spans = [list(to_span(s, e)) for s, e in verse.add]
        red_spans = [list(to_span(s, e)) for s, e in verse.red]
        par = [to_span(p, p)[0] for p in verse.par]
        self.stats["added_spans"] += len(add_spans)
        self.stats["red_spans"] += len(red_spans)
        self.stats["paragraph_marks"] += len(par)

        self.canonical.append(f"{verse.book} {verse.chapter}:{verse.number}\t{text}\n")
        self.annotations.append({
            "b": verse.book, "c": verse.chapter, "v": verse.number,
            "n": len(tokens),
            "w": w_spans, "add": add_spans, "red": red_spans, "par": par,
        })

    def write(self, out_dir, source):
        canon_bytes = "".join(self.canonical).encode("utf-8")
        canon_sha = hashlib.sha256(canon_bytes).hexdigest()
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "canonical.txt"), "w", encoding="utf-8", newline="\n") as f:
            f.write("".join(self.canonical))
        with open(os.path.join(out_dir, "annotations.jsonl"), "w", encoding="utf-8", newline="\n") as f:
            for rec in self.annotations:
                f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
        with open(os.path.join(out_dir, "books.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(self.book_meta, f, ensure_ascii=False, indent=2)
            f.write("\n")
        with open(source, "rb") as f:
            source_sha = hashlib.sha256(f.read()).hexdigest()
        report = {
            "source": source,
            "source_sha256": source_sha,
            "canonical_sha256": canon_sha,
            "canonical_bytes": len(canon_bytes),
            "books": len(self.book_meta),
            "chapters": sum(b["chapters"] for b in self.book_meta),
            "verses": self.stats["verses"],
            "tokens": self.stats["tokens"],
            "distinct_tokens": len(self.tokens_seen),
            "strong_spans": self.stats["strong_spans"],
            "empty_strong_spans": self.stats["empty_strong_spans"],
            "added_spans": self.stats["added_spans"],
            "red_spans": self.stats["red_spans"],
            "paragraph_marks": self.stats["paragraph_marks"],
            "non_ascii": dict(self.non_ascii.most_common(30)),
            "punctuation": dict(self.punctuation.most_common(40)),
        }
        with open(os.path.join(out_dir, "extract-report.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
            f.write("\n")
        return report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", nargs="?", default="data/source/kjv.osis.xml")
    ap.add_argument("--out-dir", default="data/build")
    args = ap.parse_args()
    ex = Extractor()
    ex.run(args.source)
    report = ex.write(args.out_dir, args.source)
    print(json.dumps({k: v for k, v in report.items() if k not in ("non_ascii", "punctuation")}, indent=2))
    print("non-ascii:", report["non_ascii"])
    print("punctuation:", report["punctuation"])


if __name__ == "__main__":
    main()
