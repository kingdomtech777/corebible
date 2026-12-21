# CB-RELEASE/1 — signed release attestation

The manifest and book hashes prove **integrity**. A release signature proves
**who attested to that root**. It does not prove that the hosting server is
honest, and it does not by itself prove that the signer is trustworthy — that
comes from publishing the key fingerprint through an independent channel.

## 1. Descriptor

`dist/release.json` contains a canonical-JSON descriptor:

```json
{
  "spec": "corebible/release/1",
  "edition": "Berean Standard Bible",
  "manifestRoot": "a934631e…",
  "textRoot": "d0430155…",
  "rendererRoot": "32536915…",
  "dictionary": "14205f42…",
  "prior": "ad312c04…",
  "source": "428318b1…",
  "keyId": "aff0101b…"
}
```

- `manifestRoot` binds the whole archive manifest.
- `textRoot` binds the 66 book leaves.
- `rendererRoot` is `SHA-256(canonicalJson(manifest.renderer))` — the renderer
  and codec files.
- `dictionary`, `prior`, `source` bind the shared model and source provenance.
- `keyId` is the SHA-256 fingerprint of the public key.

## 2. Signature

`release.json`:

```json
{
  "spec": "corebible/release/1",
  "algorithm": "ECDSA-P256-SHA256",
  "descriptor": {…},
  "publicKey": "base64 SPKI",
  "signature": "base64 r||s (64 bytes)"
}
```

The signature is over `UTF-8(canonicalJson(descriptor))`, using ECDSA P-256 with
SHA-256 and IEEE P1363 raw `r||s` encoding. This is verifiable in Node and with
WebCrypto:

```js
const key = await crypto.subtle.importKey(
  "spki", keyBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
);
const ok = await crypto.subtle.verify(
  { name: "ECDSA", hash: "SHA-256" }, key, signatureBytes, descriptorBytes,
);
```

## 3. Trust anchor — the “core location”

The archive host is **not** the trust root. A malicious host can serve a
different renderer, manifest, release, or public key. The signature is only
meaningful if the key fingerprint is obtained independently.

Publish this tuple through one or more channels outside the archive host:

| Channel | Example |
|---|---|
| DNS TXT | `_corebible.example.org TXT "v=cb1; keyId=bdcc…; manifestRoot=8408…; release=https://example.org/release.json"` |
| HTTPS well-known | `https://example.org/.well-known/corebible.json` (signed descriptor) |
| Git/release notes | a signed tag or release announcement with `keyId` and `manifestRoot` |
| Printed/offline seed | the seed text plus key fingerprint on paper or a QR code |
| OpenTimestamps | anchor `manifestRoot`/release hash to prove existence by a date |

The **key fingerprint is the identity anchor**; the **manifest root is the
content anchor**; `release.json` is the signed statement connecting them.

## 4. What the renderer can and cannot prove

The renderer:

- verifies the manifest root, dictionary, prior, every book shard, annotation
  layer and lexicon;
- verifies the release signature and that the descriptor matches the manifest;
- displays the key fingerprint.

It cannot prove that the JavaScript currently running is the signed renderer: a
malicious host can serve a modified page that lies about verification. To close
that gap:

1. compare the displayed `keyId` with the out-of-band value;
2. hash the `site/` files independently (`sha256sum`, a CLI verifier) and
   compare with `rendererRoot`;
3. use Subresource Integrity where the HTML is trusted but assets are elsewhere;
4. use a browser extension or local verifier that is not served by the archive
   host.

The archive’s `rendererRoot` and the release signature make those checks
possible; they do not replace them.

## 5. Key management

- The private key lives outside the repository (`keys/`, gitignored) and is
  never distributed.
- `npm run sign:init` creates a P-256 key; back it up and restrict access.
- `npm run sign` signs `dist/manifest.json` and writes `dist/release.json`,
  `dist/release.txt`, and the public key under `dist/keys/`.
- `npm run verify:release` checks the release against the manifest.
- `npm run verify` includes release checks when `dist/release.json` exists.
- ECDSA signatures are randomized, so re-signing produces a different
  `release.json`; the **build** remains reproducible, the **signature** is a
  separate attestation.
- A real publication should record the key fingerprint in a signed release
  note, DNS/TXT or a well-known file, and ideally anchor the root with
  OpenTimestamps.

## 6. Current demo release

```
manifestRoot  a934631eb59d081de2f3f7033c6eb609ff1cf78cfbfa7c98140539e17bd6be34
textRoot      d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
rendererRoot  325369155b4bc504aa73375fa8b38086d91162798c4b33296934f177a7d3b7b0
keyId         aff0101bca9b7ad18c568c745e7a64085be93d7bd100e575c51381da229405de
```

This key is a project demo key. For a public archive, generate a dedicated key,
protect it offline, and publish the fingerprint through a channel independent of
the site.
