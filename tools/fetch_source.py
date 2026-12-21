#!/usr/bin/env python3
"""Fetch and verify the pinned CoreBible source texts.

The KJV source is CrossWire KJV at a fixed commit; the second text is an
independent digitization used only for extraction cross-checks.
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import urllib.request

SOURCES = {
    "kjv.osis.xml": {
        "url": "https://gitlab.com/crosswire-bible-society/kjv/-/raw/"
               "d490be7e34762deb2c76cb2c1306d4808e27890d/kjv.osis.xml",
        "sha256": "4bcbfe45722fca396adbeac9c81025bbb173cb1e30296da90864f0400cb0e3f5",
        "bytes": 28043075,
    },
    "scrollmapper-kjv.txt": {
        "url": "https://raw.githubusercontent.com/scrollmapper/bible_databases/"
               "master/formats/txt/KJV.txt",
        "sha256": "83b337b72af091f72a71d6ce462c3c9de18e85506b82a4e15c2f06e0c003370e",
        "bytes": 4379666,
    },
    "tbesg.txt": {
        "url": "https://raw.githubusercontent.com/STEPBible/STEPBible-Data/"
               "5de0a47f35f0fc13dfe1430d104e5db8a4285f9c/Lexicons/"
               "TBESG%20-%20Translators%20Brief%20lexicon%20of%20Extended%20"
               "Strongs%20for%20Greek%20-%20STEPBible.org%20CC%20BY.txt",
        "sha256": "734a5b64a1152f67604bf09d32f15c0ba537151961752fcf168087b41b4d93ea",
        "bytes": 4736983,
    },
    "hebrewstrong.xml": {
        "url": "https://raw.githubusercontent.com/openscriptures/HebrewLexicon/"
               "21c9add13bc727d3a951361778e97e3ff7afd1ce/HebrewStrong.xml",
        "sha256": "a628f4f89f8bdaf2483fd3faf1abc8653cc6717758dfc9f24beb7571d9bdd0c4",
        "bytes": 2749042,
    },
    "bsb/BSB_strongs_usj.zip": {
        "url": "https://github.com/BSB-publishing/bsb2usfm/releases/download/"
               "v5.24/BSB_strongs_usj.zip",
        "sha256": "428318b1dd18a793d9b5da50f397910e2ad6631bb19fb3cbbfa273df7960a9f3",
        "bytes": 4353467,
    },
}


def download(url):
    if shutil.which("curl"):
        proc = subprocess.run(
            ["curl", "-sL", "--max-time", "240", url],
            check=True, capture_output=True,
        )
        return proc.stdout
    with urllib.request.urlopen(url, timeout=240) as resp:
        return resp.read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default="data/source")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--no-reference", action="store_true")
    ap.add_argument("--no-lexicon", action="store_true")
    ap.add_argument("--no-bsb", action="store_true")
    ap.add_argument("--no-kjv", action="store_true")
    args = ap.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    wanted = [] if args.no_kjv else ["kjv.osis.xml"]
    if not args.no_kjv and not args.no_reference:
        wanted.append("scrollmapper-kjv.txt")
    if not args.no_lexicon:
        wanted.extend(["tbesg.txt", "hebrewstrong.xml"])
    if not args.no_bsb:
        wanted.append("bsb/BSB_strongs_usj.zip")

    for name in wanted:
        spec = SOURCES[name]
        path = os.path.join(args.out_dir, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if os.path.exists(path) and not args.force:
            with open(path, "rb") as f:
                data = f.read()
            if len(data) == spec["bytes"] and hashlib.sha256(data).hexdigest() == spec["sha256"]:
                print(f"ok      {path} ({len(data)} bytes)")
                continue
            print(f"stale   {path}; downloading")
        print(f"fetch   {spec['url']}")
        data = download(spec["url"])
        if len(data) != spec["bytes"]:
            sys.exit(f"{name}: expected {spec['bytes']} bytes, got {len(data)}")
        digest = hashlib.sha256(data).hexdigest()
        if digest != spec["sha256"]:
            sys.exit(f"{name}: sha256 {digest} != {spec['sha256']}")
        tmp = path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
        print(f"ok      {path} ({len(data)} bytes, sha256 {digest})")


if __name__ == "__main__":
    main()
