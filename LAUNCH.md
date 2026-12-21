# CoreBible v1.0 — complete launch guide

This guide takes you from the local project to a public GitHub repository, a
signed release, an IPFS/static site, and a permanence checklist. Commands are
written for Linux/macOS. Replace `<YOUR_GITHUB_USERNAME>` and `<SITE_CID>` with
your own values.

---

## 0. What CoreBible is, in plain English

CoreBible is a **verifiable archive of the Berean Standard Bible**:

- the exact BSB text is split into 66 compressed book files;
- each book has a SHA-256 fingerprint;
- all 66 fingerprints combine into one `textRoot`;
- a manifest lists the books, the dictionary, the shared model, the annotations
  and the lexicon;
- a browser renderer checks every hash **before** showing a word;
- a signed release proves *who* attested to that archive.

**What it solves**

- You do not have to trust one website or API: any mirror that serves the right
  bytes is as good as any other.
- Provenance is explicit: source release, hashes, extraction profile, omissions.
- Study layers (Strong’s, italics, red letter, definitions) cannot silently
  change the scripture text.
- A future better codec changes the compressed files, not the text identity.
- The BSB text and tagging are public domain/CC0 worldwide.

**What it does not solve**

- It does not prove the signer is trustworthy; that comes from publishing the
  key fingerprint independently.
- It does not guarantee permanence; that requires pinning, mirrors and
  maintenance.
- It is not a full study-Bible app (no search, notes, maps or interlinear yet).
- It is one BSB edition, not a manuscript collation.

**Current v1.0.1 values**

```
manifestRoot  f55bc70bb7164e9402beaedcb8041fd08132b377e3caa9fa085a52a8ce0261e3
textRoot      d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
rendererRoot  4453df870fd0cf018275ded5ec3dcc9dc4db024ae735851ccb040b91ab450e7b
keyId         aff0101bca9b7ad18c568c745e7a64085be93d7bd100e575c51381da229405de
release date  2026-12-21
```

These values will change if you rebuild the renderer or re-sign with a different
key. The commands below always show the current values; compare them with the
release notes.

---

## 1. Requirements

Install:

- **Node.js 20 or newer** — https://nodejs.org/
- **Python 3.12 or newer** — https://www.python.org/
- **git** — https://git-scm.com/
- **GitHub CLI (`gh`)** — optional but easiest for creating the repo:
  https://cli.github.com/
- **IPFS Kubo** — only when publishing to IPFS: https://dist.ipfs.tech/#kubo
- Optional: a pinning account (Pinata, Filebase, Storacha/web3.storage,
  Lighthouse), a domain name, an Arweave account.

Check:

```bash
node --version     # v20 or newer
python3 --version  # 3.12 or newer
git --version
```

---

## 2. Build and verify locally from scratch

```bash
cd /home/mark/Projects/corebible

npm run fetch:bsb      # downloads BSB, STEPBible TBESG and Open Scriptures HebrewStrong
npm run extract        # BSB USJ -> canonical text + Strong's annotations
npm run lexicon        # builds the Greek/Hebrew definitions layer
npm run build          # dictionary, prior, 66 shards, 66 layers, manifest, seed
npm run package:site   # creates site/ and stages the committed signed release
npm test               # 17 tests
npm run verify         # 550 checks, including the signed release
npm run verify:release # signature check
npm run serve          # http://localhost:8080/src/renderer/index.html
```

`npm run fetch` also downloads the legacy KJV source; `npm run fetch:bsb` avoids
that. The build is deterministic; the signature is a separate attestation.

What you should see in the browser:

- **Verified · Berean Standard Bible · … · signed**
- the key fingerprint in “Verified hashes and sizes”;
- a Chapter selector, previous/next buttons;
- a shareable URL such as `#GEN/2`;
- a Strong’s panel with H7225 → רֵאשִׁית / “first”.

To open the **packaged** site instead of the dev page:

```bash
npm run package:site
python3 -m http.server 8080
# open http://localhost:8080/site/
```

---

## 3. Review the data

All generated data is in `data/build-bsb/` and `dist/`.

| Path | What it holds |
|---|---|
| `data/build-bsb/canonical.txt` | exact BSB text, one verse per line |
| `data/build-bsb/annotations.jsonl` | Strong’s/italic/red-letter spans |
| `data/build-bsb/lexicon.json` | 13,760 definitions |
| `dist/manifest.json` | roots, hashes, CIDs, all 66 books |
| `dist/books/GEN.cbb` | compressed book shard |
| `dist/layers/*.json.gz` | annotation and lexicon layers |
| `dist/release.json` | signed release |
| `dist/seed.json` / `seed.txt` | bootstrap |
| `site/` | self-contained site for hosting/IPFS |

Inspection commands:

```bash
npm run inspect -- files
npm run inspect -- manifest
npm run inspect -- book GEN 1
npm run inspect -- book GEN 0       # whole book
npm run inspect -- verse GEN 1 1
npm run inspect -- lexicon H7225
```

---

## 4. Signing v1.0 — how and where

The archive hashes prove **integrity**. The signature proves **who attested** to
the archive. It signs a descriptor containing:

```
manifestRoot + textRoot + rendererRoot + dictionary/prior/source hashes + keyId
```

`rendererRoot` covers the renderer HTML, JS, CSS and codec files through the
manifest’s `renderer` map.

### 4.1 Create a dedicated key

A demo key already exists in `keys/`. For a real public release, rotate it:

```bash
# Back up the old demo key first if you want to keep it.
mv keys keys.demo

npm run sign:init
```

`sign:init` writes:

```
keys/corebible.ecdsa.key.pem   # PRIVATE — never commit or upload
keys/corebible.pub.pem         # public
```

It prints a **fingerprint** (`keyId`). Copy that fingerprint somewhere safe.
Back up the private key to an encrypted USB drive or password manager. If you
lose it, you cannot sign updates under the same identity; if someone steals it,
they can sign malicious releases under your fingerprint.

### 4.2 Sign the release

```bash
npm run sign
npm run verify:release
```

This writes:

```
dist/release.json      # descriptor + signature + public key
dist/release.txt       # human-readable summary
dist/keys/corebible.pub
release/release.json   # committed mirror, so CI can verify
release/release.txt
release/corebible.pub
```

The private key is **not** in any of those. `release/` is committed; `keys/` is
gitignored.

### 4.3 Publish the fingerprint out-of-band

This is the trust anchor. Publish the `keyId` and `manifestRoot` somewhere that
is not the archive host:

- GitHub release notes and the repository README;
- a DNS TXT record at a domain you control:
  ```
  _corebible.example.org. TXT "v=cb1; keyId=<FINGERPRINT>; manifestRoot=<ROOT>; release=https://example.org/release.json"
  ```
- `https://example.org/.well-known/corebible.json` with the signed descriptor;
- a printed/offline seed;
- an OpenTimestamps proof of the release.

A mirror that replaces the renderer, manifest, release and key will fail the
fingerprint comparison that users make against your published value.

**Important:** a web page cannot prove its own code is honest. The renderer can
verify the data and release, but a malicious host could serve modified
JavaScript. Users must compare the fingerprint with an independent source, or
verify the `site/` files with a local tool.

---

## 5. Put it on GitHub as a public repository

> This workspace is already a git repository with a `v1.0.1` commit and tag.
> If you are using it directly, skip the `git init`/commit/tag commands
> below and start with the remote/auth steps. If you copied the files somewhere
> else, initialize first.

Before pushing, replace `YOUR-GITHUB-USERNAME` in `CITATION.cff` and any README
links with your actual GitHub username.

### Option A — GitHub CLI (easiest)

```bash
# one-time
gh auth login          # choose GitHub.com, HTTPS, browser login

cd /home/mark/Projects/corebible
git init -b main       # only if this is not already a git repo
git add .
git commit -m "CoreBible v1.0.1: BSB archive, signed release, client renderer"

gh repo create corebible --public --source=. --remote=origin --push
git tag -a v1.0.1 -m "CoreBible v1.0.1"
git push origin v1.0.1
```

### Option B — git + GitHub website

1. On GitHub: **New repository** → name `corebible` → **Public** → do **not**
   add a README/.gitignore/license → Create.
2. Copy the HTTPS URL, e.g. `https://github.com/<YOUR_GITHUB_USERNAME>/corebible.git`.
3. In the terminal:

```bash
cd /home/mark/Projects/corebible
git init -b main
git config user.name "Your Name"
git config user.email "you@example.com"
git add .
git commit -m "CoreBible v1.0.1: BSB archive, signed release, client renderer"

git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/corebible.git
git push -u origin main
git tag -a v1.0.1 -m "CoreBible v1.0.1"
git push origin v1.0.1
```

When git asks for a password, GitHub requires a **personal access token**
(classic, `repo` scope) or SSH. Create one at:
GitHub → Settings → Developer settings → Personal access tokens → Tokens
(classic) → Generate new token → `repo` → copy it and use it as the password.
Never share or commit the token.

### Enable the demo site

GitHub repository → **Settings** → **Pages** → **Build and deployment** →
**Source: GitHub Actions**. The `Deploy site` workflow runs on the next push to
`main` and publishes the signed `site/`.

URL:

```
https://<YOUR_GITHUB_USERNAME>.github.io/corebible/
```

---

## 6. Create the v1.0 GitHub release

```bash
cd /home/mark/Projects/corebible
npm run build
npm run package:site
npm run package:sources
npm test
npm run verify
npm run verify:release

zip -r corebible-site-v1.0.1.zip site
zip -r corebible-data-v1.0.1.zip dist
sha256sum corebible-site-v1.0.1.zip corebible-data-v1.0.1.zip corebible-sources-v1.0.1.zip > SHA256SUMS
```

Create the release:

```bash
gh release create v1.0.1 \
  corebible-site-v1.0.1.zip \
  corebible-data-v1.0.1.zip \
  corebible-sources-v1.0.1.zip \
  SHA256SUMS \
  dist/manifest.json \
  dist/release.json \
  dist/release.txt \
  dist/seed.json \
  dist/seed.txt \
  --title "CoreBible v1.0.1 — Berean Standard Bible" \
  --notes-file RELEASE_NOTES.md
```

Or use GitHub → Releases → Draft a new release and upload the same files in the
web UI.

GitHub release assets are an additional mirror and are easy for non-technical
users to download.

---

## 7. Publish to IPFS

### 7.1 Install Kubo

Download the latest Kubo for your OS from https://dist.ipfs.tech/#kubo.
Example for Linux amd64 (replace `<KUBO_VERSION>` with the version you
downloaded):

```bash
curl -LO https://dist.ipfs.tech/kubo/v<KUBO_VERSION>/kubo_v<KUBO_VERSION>_linux-amd64.tar.gz
tar -xzf kubo_v<KUBO_VERSION>_linux-amd64.tar.gz
sudo mv kubo/ipfs /usr/local/bin/
ipfs --version
```

Initialise and start the daemon (leave this terminal open):

```bash
ipfs init
ipfs daemon
```

### 7.2 Pin the archive data

In a second terminal:

```bash
cd /home/mark/Projects/corebible
npm run publish:check   # verifies every artifact and prints CIDs
npm run publish:pin     # ipfs block put --cid-codec=raw … + ipfs pin add
```

The 1.3 MB lexicon uses `--allow-big-block`. `dist/pin-report.json` records each
artifact, its CID and whether it was pinned.

### 7.3 Publish the site directory

```bash
ipfs add -r --cid-version=1 --pin=true site
```

The last line is the **site CID**. Test it with a trailing slash:

```
https://ipfs.io/ipfs/<SITE_CID>/
https://dweb.link/ipfs/<SITE_CID>/
```

The site verifies the manifest and release regardless of gateway. Record the
site CID in `RELEASE_NOTES.md`, the GitHub release description and the README.

### 7.4 Pin remotely (so it survives your machine)

Using Pinata (or any Pinning Services API provider):

1. Create a Pinata account and an API JWT with pinning permissions.
2. Add the remote service to Kubo:

```bash
ipfs pin remote service add pinata https://api.pinata.cloud/psa <PINATA_JWT>
```

3. Pin the site directory and the manifest:

```bash
ipfs pin remote add --service=pinata --name=corebible-v1-site <SITE_CID>
ipfs pin remote add --service=pinata --name=corebible-v1-manifest <MANIFEST_CID>
```

Pinning the site directory also keeps its child blocks. Use a second provider
(Filebase, Storacha/web3.storage, Lighthouse) as well; one provider is not
permanence.

**Pinata Free note:** Pinata Free does not include pin-by-CID, and its
`*.mypinata.cloud` gateway will not serve HTML. On the free plan, upload the
`site/` folder and the source bundle directly through the Pinata app, and serve
the HTML entry point through another gateway. The current CIDs and gateways are
recorded in `MIRRORS.md`.

Keep the JWT secret. Do not put it in the repository or in a public shell
history.

### 7.5 Filecoin and Arweave (stronger permanence)

- **Filecoin:** use a storage provider or a service such as Storacha/web3.storage
  or Lighthouse. Upload `corebible-site-v1.0.1.zip` or the `site/` folder;
  record the CID/deal ID in the release notes. Filecoin deals have a duration;
  renew them.
- **Arweave:** use ArDrive or another Arweave client to upload the site zip;
  record the transaction ID. Arweave is pay-once, but you still need to keep the
  transaction ID and a gateway URL. See [`ARWEAVE.md`](ARWEAVE.md) for the
  current Turbo CLI procedure and verification steps.
- **Zenodo / Software Heritage:** connect the GitHub repository to Zenodo to
  mint a DOI for the release; submit the repository to Software Heritage for
  source-code preservation.

### 7.6 Timestamp the release

```bash
pip install opentimestamps-client
ots stamp dist/release.json
ots upgrade dist/release.json.ots
ots verify dist/release.json.ots
```

Upload `dist/release.json.ots` to the GitHub release. This proves the release
existed by the timestamp date; it does not prove authorship.

---

## 8. Permanence checklist

- [ ] GitHub public repository with the source and `release/`
- [ ] GitHub release `v1.0.1` with site/data/source assets + SHA256SUMS
- [ ] GitHub Pages site enabled and working
- [x] IPFS site directory CID pinned (Pinata)
- [x] Source bundle CID pinned (Pinata)
- [ ] The same CID pinned on at least two remote providers
- [ ] Data artifacts pinned (`publish:pin`)
- [ ] Filecoin deal or Arweave transaction for the site/archive
- [ ] OpenTimestamps proof uploaded
- [ ] Key fingerprint and manifest root in release notes/README
- [ ] DNS TXT or `.well-known/corebible.json` anchor (if you own a domain)

Current mirror CIDs and gateway URLs are recorded in [`MIRRORS.md`](MIRRORS.md).
- [ ] Seed backed up offline (printed/encrypted)
- [ ] Calendar reminder to re-check pins and re-verify every 3–6 months
- [ ] Optional: DOI via Zenodo; Software Heritage archive
- [ ] Optional: institutional mirror (library, seminary, Bible society)

Run this periodically:

```bash
cd corebible
npm run publish:check
npm run verify
npm run verify:release
```

If a CID is unpinned, re-pin it. If a gateway is dead, add another mirror.

---

## 9. Verification steps for users

### From the website

1. Open the site.
2. The status must say **Verified … signed**.
3. Open “Verified hashes and sizes” and compare the `keyId` with the fingerprint
   in the GitHub release notes or your DNS record.
4. Click a Strong’s word; the definitions are from the separate lexicon layer.
5. Copy the URL (`#GEN/2`); reloading restores the same chapter.

### From the command line

```bash
git clone https://github.com/<YOUR_GITHUB_USERNAME>/corebible.git
cd corebible

# Verify a downloaded dist/ (release zip) without needing the source corpus:
node tools/verify.mjs /path/to/dist
node tools/sign_release.mjs --verify --dist=/path/to/dist

# Or build from source and verify everything:
npm run fetch:bsb
npm run extract
npm run lexicon
npm run build
npm run package:site
npm test
npm run verify
npm run verify:release
```

When the source corpus is absent, the verifier still checks the manifest root,
every shard, every layer, the prior and the release signature; it prints a note
that it skipped the source-text diff and `textRoot` recomputation.

### What a signature does and does not prove

- It proves the release descriptor was signed by the key whose fingerprint is
  `keyId`.
- It does **not** prove the signer is honest or that the running web page was not
  modified.
- Compare the fingerprint through an independent channel; for high-assurance
  use, verify the `site/` files with a local tool or hash them with `sha256sum`.

---

## 10. Replicate from zero

```bash
git clone https://github.com/<YOUR_GITHUB_USERNAME>/corebible.git
cd corebible

node --version        # 20+
python3 --version     # 3.12+

npm run fetch:bsb     # ~12 MB download
npm run extract
npm run lexicon
npm run build
npm run package:site
npm test
npm run verify
npm run verify:release
npm run serve
```

To publish your own edition/release, generate your own key:

```bash
mv keys keys.demo
npm run sign:init
npm run sign
npm run verify:release
npm run package:site
```

Then publish under your own fingerprint. Different keys produce different
`keyId`s; the archive roots can stay the same if the build is identical.

---

## 11. Versioning rules

- Never mutate an existing published root.
- For a text or renderer change: rebuild, test, sign a new release, commit
  `release/`, tag a new version, publish new assets and pin the new site CID.
- Keep old releases available; mirrors and users may still reference them.
- Keep the private key offline. Rotate only with a clear announcement and a new
  fingerprint.
- The KJV tooling is legacy; `npm run build:kjv` writes `dist/kjv/` and is not
  part of v1.0.

---

## 12. Troubleshooting

**`EADDRINUSE: 8080`**

```bash
ps -eo pid,args | grep 'tools/serve.mjs' | grep -v grep
kill <PID>
# or use another port
PORT=8081 npm run serve
```

**`ipfs: command not found`** — Kubo is not installed or not on `PATH`; see
§7.1.

**`release signature invalid` after rebuilding** — the renderer changed, so the
manifest root/rendererRoot changed. Re-run `npm run sign` and commit
`release/`; CI will verify the new release.

**GitHub Pages shows an old site** — check the Actions run and the Pages source
setting; hard-refresh the browser.

**IPFS gateway 504/timeout** — try `https://dweb.link/ipfs/<CID>/`,
`https://cloudflare-ipfs.com/ipfs/<CID>/`, or a local gateway
`http://localhost:8080/ipfs/<CID>/`.

**Pinata remote pin fails** — check the JWT permissions and that the CID is
pinned locally first; the remote service must be able to fetch it.

**`npm run fetch` is slow** — use `npm run fetch:bsb`; it skips the 28 MB KJV
source and the reference text.

---

## 13. What to say when sharing

> CoreBible v1.0 is a reproducible, content-addressed Berean Standard Bible:
> 66 independently verifiable book shards, a Merkle text root, separate
> Strong’s/lexicon layers, a signed release, and a dependency-free browser
> renderer that verifies every byte before display. It is CC0 text, works on
> static hosts and IPFS, and can be mirrored without trusting the mirror.

What it does not claim: it is not a manuscript collation, not a complete study
app, and not permanent unless people keep pinning and mirroring it.

---

## 14. Plain-English glossary

- **Hash / fingerprint** — a short fixed-length code calculated from a file. If
  one byte changes, the hash changes. SHA-256 is the one used here.
- **Root** — a hash that represents a whole collection. `textRoot` represents all
  66 books; `manifestRoot` represents the entire archive index.
- **Manifest** — the JSON index that lists every book, layer, hash and CID.
- **CID** — Content Identifier, the IPFS address of a file or folder. It is
  derived from the content, so the same bytes always get the same CID.
- **IPFS** — a distributed file system addressed by content rather than by a
  server name.
- **Pinning** — asking an IPFS node or service to keep a CID stored. A CID does
  not stay available automatically.
- **Gateway** — an HTTP website that serves IPFS content, e.g.
  `https://ipfs.io/ipfs/<CID>/`.
- **Signature** — a cryptographic stamp made with a private key. Anyone with the
  matching public key can check that the release was signed by that key.
- **keyId** — the fingerprint of the public key. This is the value you publish
  out-of-band so users know which key to trust.
- **Repository** — the git project folder; GitHub hosts a copy.
- **Release asset** — a file attached to a GitHub release, such as the site zip.

## 15. First 15 minutes (fast path)

```bash
cd /home/mark/Projects/corebible

# 1. Rebuild and verify locally
npm run fetch:bsb
npm run extract
npm run lexicon
npm run build
npm run package:site
npm test
npm run verify
npm run verify:release

# 2. Create the GitHub repo (after `gh auth login`)
gh repo create corebible --public --source=. --remote=origin --push
git push origin v1.0.1

# 3. Create the release assets
zip -r corebible-site-v1.0.1.zip site
zip -r corebible-data-v1.0.1.zip dist
npm run package:sources
sha256sum corebible-site-v1.0.1.zip corebible-data-v1.0.1.zip corebible-sources-v1.0.1.zip > SHA256SUMS
gh release create v1.0.1 corebible-site-v1.0.1.zip corebible-data-v1.0.1.zip corebible-sources-v1.0.1.zip SHA256SUMS \
  dist/manifest.json dist/release.json dist/release.txt dist/seed.json dist/seed.txt \
  --title "CoreBible v1.0.1 — Berean Standard Bible" --notes-file RELEASE_NOTES.md

# 4. IPFS (after installing/running Kubo)
npm run publish:check
npm run publish:pin
ipfs add -r --cid-version=1 --pin=true site
# copy the final directory CID, then pin it remotely as described in §7.
```
