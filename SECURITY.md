# Security and release keys

## Reporting

Open a private security advisory through the GitHub repository, or contact the
maintainer through the address in the repository profile. Do not post private
keys, tokens or unreleased vulnerabilities in a public issue.

## Release key

The v1.0 demo release is signed with ECDSA P-256:

```
keyId (SHA-256 of SPKI): bdcc6342742e121f7d5d83a9284683c5da3819b836e9bb37a58dab4788389886
```

The private key is stored outside the repository in `keys/` and is never
committed or distributed. For a formal publication, generate a dedicated key,
protect it offline, and publish the fingerprint through a channel independent of
the archive host (DNS TXT, HTTPS `.well-known`, signed release notes or a
printed seed).

## What the signature covers

`dist/release.json` signs a descriptor containing:

- `manifestRoot` — the archive manifest;
- `textRoot` — the 66-book Merkle root;
- `rendererRoot` — the renderer/codec file hashes;
- dictionary, prior and source hashes;
- `keyId` — the public-key fingerprint.

## What it does not cover

A malicious host can serve a modified HTML/JS page that lies about verification.
The signature is only meaningful when the displayed fingerprint is compared with
an independent source, or when the `site/` files are hashed/verified by a local
tool.

## Key rotation

To rotate:

```bash
mv keys keys.old
npm run sign:init
npm run sign
npm run verify:release
npm run package:site
```

Commit the new `release/` and publish the new fingerprint. Never reuse a
compromised key.
