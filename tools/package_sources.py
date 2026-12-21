#!/usr/bin/env python3
"""Build the offline source bundle for a CoreBible release.

The bundle contains the exact pinned raw inputs used by the build, the derived
extraction files for audit, a machine-readable description and rebuild
instructions. It is intended to be attached to the GitHub release and mirrored
alongside the site so the archive can be rebuilt without any upstream host.

Run from the repository root after `npm run build` and `npm run sign`:

    python3 -I tools/package_sources.py --version 1.0.1
"""

import argparse
import datetime
import hashlib
import json
import os
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path.cwd()
PACKAGING = ROOT / "packaging" / "sources"

RAW = [
    {
        "key": "bsb",
        "path": "source/BSB_strongs_usj.zip",
        "local": "data/source/bsb/BSB_strongs_usj.zip",
        "sha256": "428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3",
        "bytes": 4353467,
        "url": "https://github.com/BSB-publishing/bsb2usfm/releases/download/v5.24/BSB_strongs_usj.zip",
        "pin": "v5.24",
        "license": "CC0 1.0 / public domain",
        "role": "BSB 5.24 USJ source (text, Strong's, supplied words, words of Christ)",
    },
    {
        "key": "tbesg",
        "path": "source/tbesg.txt",
        "local": "data/source/tbesg.txt",
        "sha256": "734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea",
        "bytes": 4736983,
        "url": "https://github.com/STEPBible/STEPBible-Data",
        "pin": "commit 5de0a47f35f0fc13dfe1430d104e5db8a4285f9c",
        "license": "CC BY 4.0",
        "role": "STEPBible TBESG Greek lexicon source",
    },
    {
        "key": "hebrewstrong",
        "path": "source/hebrewstrong.xml",
        "local": "data/source/hebrewstrong.xml",
        "sha256": "a628f4f89f8bdaf2483fd3faf1abc8653cc6717758dfc9f24beb7571d9bdd0c4",
        "bytes": 2749042,
        "url": "https://github.com/openscriptures/HebrewLexicon",
        "pin": "commit 21c9add13bc727d3a951361778e97e3ff7afd1ce",
        "license": "CC BY 4.0",
        "role": "Open Scriptures HebrewStrong lexicon source",
    },
]

DERIVED = [
    {"key": "canonical", "path": "derived/canonical.txt", "local": "data/build-bsb/canonical.txt",
     "produced_by": "python3 -I tools/extract_bsb.py"},
    {"key": "annotations", "path": "derived/annotations.jsonl", "local": "data/build-bsb/annotations.jsonl",
     "produced_by": "python3 -I tools/extract_bsb.py"},
    {"key": "books", "path": "derived/books.json", "local": "data/build-bsb/books.json",
     "produced_by": "python3 -I tools/extract_bsb.py"},
    {"key": "lexicon", "path": "derived/lexicon.json", "local": "data/build-bsb/lexicon.json",
     "produced_by": "python3 -I tools/build_lexicon.py"},
    {"key": "extract_report", "path": "derived/extract-report.json", "local": "data/build-bsb/extract-report.json",
     "produced_by": "python3 -I tools/extract_bsb.py"},
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def fail(message):
    sys.exit(f"package_sources: {message}")


def check_raw(entry):
    path = ROOT / entry["local"]
    if not path.exists():
        fail(f"missing {entry['local']}; run tools/fetch_source.py first")
    size = path.stat().st_size
    if size != entry["bytes"]:
        fail(f"{entry['local']}: expected {entry['bytes']} bytes, got {size}")
    digest = sha256_file(path)
    if digest != entry["sha256"]:
        fail(f"{entry['local']}: sha256 {digest} != {entry['sha256']}")


def check_derived(entry):
    path = ROOT / entry["local"]
    if not path.exists():
        fail(f"missing {entry['local']}; run npm run extract and npm run lexicon first")
    return {
        "path": entry["path"],
        "sha256": sha256_file(path),
        "bytes": path.stat().st_size,
        "produced_by": entry["produced_by"],
    }


def substitute(template_path, values):
    text = template_path.read_text(encoding="utf-8")
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", str(value))
    if "{{" in text:
        fail(f"unresolved placeholder in {template_path.name}")
    return text


def write_text(directory, name, text):
    path = directory / name
    path.write_text(text, encoding="utf-8", newline="\n")
    return path


def sha256sums(directory):
    lines = []
    for path in sorted(p for p in directory.rglob("*") if p.is_file()):
        rel = path.relative_to(directory).as_posix()
        if rel == "SHA256SUMS":
            continue
        lines.append(f"{sha256_file(path)}  {rel}")
    return "\n".join(lines) + "\n"


def zip_add(zf, arcname, source, date_time):
    info = zipfile.ZipInfo(arcname, date_time=date_time)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = (0o100644 & 0xFFFF) << 16
    if isinstance(source, bytes):
        with zf.open(info, "w") as out:
            out.write(source)
    else:
        with open(source, "rb") as src, zf.open(info, "w") as out:
            shutil.copyfileobj(src, out, 1024 * 1024)


def verify_zip(zip_path, expected_names):
    with zipfile.ZipFile(zip_path) as zf:
        names = set(zf.namelist())
        if names != expected_names:
            missing = expected_names - names
            extra = names - expected_names
            fail(f"zip entry mismatch; missing={sorted(missing)} extra={sorted(extra)}")
        sums_name = next((n for n in names if n.endswith("/SHA256SUMS")), None)
        if not sums_name:
            fail("zip has no SHA256SUMS")
        sums = zf.read(sums_name).decode("utf-8").splitlines()
        for line in sums:
            if not line.strip():
                continue
            digest, rel = line.split("  ", 1)
            arcname = sums_name.rsplit("/", 1)[0] + "/" + rel
            if arcname not in names:
                fail(f"SHA256SUMS refers to missing entry {rel}")
            actual = hashlib.sha256(zf.read(arcname)).hexdigest()
            if actual != digest:
                fail(f"zip entry {rel}: sha256 {actual} != {digest}")
    return len(names)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="1.0.1")
    ap.add_argument("--date", default=datetime.date.today().isoformat(),
                    help="bundle date (YYYY-MM-DD); defaults to today")
    ap.add_argument("--out", default=None,
                    help="output zip path; defaults to corebible-sources-v<version>.zip")
    args = ap.parse_args()

    version = args.version
    if not version or any(ch not in "0123456789." for ch in version):
        fail(f"invalid version {version!r}")

    try:
        day = datetime.date.fromisoformat(args.date)
    except ValueError:
        fail(f"invalid --date {args.date!r}; use YYYY-MM-DD")
    date_time = (day.year, day.month, day.day, 0, 0, 0)

    manifest_path = ROOT / "dist" / "manifest.json"
    release_path = ROOT / "dist" / "release.json"
    if not manifest_path.exists():
        fail("missing dist/manifest.json; run npm run build first")
    if not release_path.exists():
        fail("missing dist/release.json; run npm run sign first")
    manifest = read_json(manifest_path)
    release = read_json(release_path)
    descriptor = release.get("descriptor", {})
    if descriptor.get("manifestRoot") != manifest.get("root"):
        fail("dist/release.json does not match dist/manifest.json; re-run npm run sign")
    if descriptor.get("textRoot") != manifest.get("canonical", {}).get("textRoot"):
        fail("release textRoot does not match manifest")

    for entry in RAW:
        check_raw(entry)
    derived = {entry["key"]: check_derived(entry) for entry in DERIVED}

    values = {
        "VERSION": version,
        "MANIFEST_ROOT": manifest["root"],
        "TEXT_ROOT": manifest["canonical"]["textRoot"],
        "RENDERER_ROOT": descriptor["rendererRoot"],
        "KEY_ID": descriptor["keyId"],
        "BSB_SHA": RAW[0]["sha256"],
        "BSB_BYTES": RAW[0]["bytes"],
        "TBESG_SHA": RAW[1]["sha256"],
        "TBESG_BYTES": RAW[1]["bytes"],
        "HEBREW_SHA": RAW[2]["sha256"],
        "HEBREW_BYTES": RAW[2]["bytes"],
        "CANONICAL_SHA": derived["canonical"]["sha256"],
        "CANONICAL_BYTES": derived["canonical"]["bytes"],
        "ANNOTATIONS_SHA": derived["annotations"]["sha256"],
        "ANNOTATIONS_BYTES": derived["annotations"]["bytes"],
        "BOOKS_SHA": derived["books"]["sha256"],
        "BOOKS_BYTES": derived["books"]["bytes"],
        "LEXICON_SHA": derived["lexicon"]["sha256"],
        "LEXICON_BYTES": derived["lexicon"]["bytes"],
        "REPORT_SHA": derived["extract_report"]["sha256"],
        "REPORT_BYTES": derived["extract_report"]["bytes"],
    }

    bundle = {
        "spec": "corebible/sources/1",
        "release": f"v{version}",
        "created": args.date,
        "roots": {
            "manifestRoot": manifest["root"],
            "textRoot": manifest["canonical"]["textRoot"],
            "rendererRoot": descriptor["rendererRoot"],
            "keyId": descriptor["keyId"],
        },
        "raw": {
            entry["key"]: {
                "path": entry["path"],
                "sha256": entry["sha256"],
                "bytes": entry["bytes"],
                "url": entry["url"],
                "pin": entry["pin"],
                "license": entry["license"],
                "role": entry["role"],
            }
            for entry in RAW
        },
        "derived": derived,
        "notIncluded": [
            "legacy KJV sources and tooling",
            "private ECDSA signing key",
            "compressed shards/site (see corebible-data and corebible-site zips)",
        ],
        "rebuild": {
            "expected": {
                "manifestRoot": manifest["root"],
                "textRoot": manifest["canonical"]["textRoot"],
            },
            "commands": [
                "npm run extract",
                "npm run lexicon",
                "npm run build",
                "npm run package:site",
                "npm run verify",
            ],
        },
    }

    bundle_name = f"corebible-sources-v{version}"
    with tempfile.TemporaryDirectory(prefix="corebible-sources-") as tmp:
        stage = Path(tmp) / bundle_name
        stage.mkdir()
        (stage / "source").mkdir()
        (stage / "derived").mkdir()

        write_text(stage, "README.md",
                   substitute(PACKAGING / "README.md.tmpl", values))
        write_text(stage, "SOURCES.md",
                   substitute(PACKAGING / "SOURCES.md.tmpl", values))
        write_text(stage, "REBUILD.md",
                   substitute(PACKAGING / "REBUILD.md.tmpl", values))
        write_text(stage, "bundle.json",
                   json.dumps(bundle, indent=2, ensure_ascii=False) + "\n")

        for entry in RAW:
            shutil.copyfile(ROOT / entry["local"], stage / entry["path"])
        for entry in DERIVED:
            shutil.copyfile(ROOT / entry["local"], stage / entry["path"])

        write_text(stage, "SHA256SUMS", sha256sums(stage))

        out = Path(args.out) if args.out else ROOT / f"{bundle_name}.zip"
        if out.exists():
            out.unlink()
        expected = {f"{bundle_name}/{p.relative_to(stage).as_posix()}"
                    for p in stage.rglob("*") if p.is_file()}
        with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED,
                             compresslevel=9, allowZip64=True) as zf:
            for path in sorted(p for p in stage.rglob("*") if p.is_file()):
                rel = path.relative_to(stage).as_posix()
                zip_add(zf, f"{bundle_name}/{rel}", path, date_time)

        count = verify_zip(out, expected)

    print(json.dumps({
        "bundle": str(out),
        "entries": count,
        "bytes": out.stat().st_size,
        "sha256": sha256_file(out),
        "version": version,
        "manifestRoot": manifest["root"],
        "textRoot": manifest["canonical"]["textRoot"],
    }, indent=2))


if __name__ == "__main__":
    main()
