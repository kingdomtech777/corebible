# CoreBible v1.0.1 mirrors

This file records the independent copies of the v1.0.1 release. The canonical
identity is the signed release and its roots, not any one URL.

## Identity

```
manifestRoot  f55bc70bb7164e9402beaedcb8041fd08132b377e3caa9fa085a52a8ce0261e3
textRoot      d0430155d3028809a2e4f7334c8c228ea061709de2a7b674ad9f12618f738539
rendererRoot  4453df870fd0cf018275ded5ec3dcc9dc4db024ae735851ccb040b91ab450e7b
keyId         aff0101bca9b7ad18c568c745e7a64085be93d7bd100e575c51381da229405de
```

## Web reader

- GitHub Pages: https://kingdomtech777.github.io/corebible/
- GitHub release: https://github.com/kingdomtech777/corebible/releases/tag/v1.0.1

### IPFS site

CID (directory):

```
bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm
```

Gateways:

- https://bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm.ipfs.inbrowser.link/
- https://ipfs.io/ipfs/bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm/
- https://dweb.link/ipfs/bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm/
- `ipfs://bafybeidfaejhsucxentsx2osdrht74rbmwcfvwgiuvpu72ztm4aa4wcvhm/`

The `inbrowser.link` gateway is a service-worker gateway: the browser fetches
and verifies the content rather than trusting the gateway.

Pinata's own `*.mypinata.cloud` gateway will **not** serve this site on the
Free plan. Pinata allows HTML uploads on any plan but only serves HTML through a
dedicated gateway with a custom domain. Use another gateway for the HTML entry
point, or the GitHub Pages site, and keep Pinata as the pin.

## Source bundle

CID (file):

```
bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce
```

Gateways:

- https://bronze-fashionable-marlin-982.mypinata.cloud/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce
- https://ipfs.io/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce
- https://dweb.link/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce
- `ipfs://bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce`

```
size     10,798,877 bytes
sha256   32b521659629164850c78b64a042385925aac8e962187e2d6969724d04ef1b1c
```

Verify:

```bash
curl -fL -o /tmp/sources.zip \
  'https://bronze-fashionable-marlin-982.mypinata.cloud/ipfs/bafybeifszlk6pojp2akvhzbqqibagoeqr6vmkak7u7hrd7dderlba7ijce'
sha256sum /tmp/sources.zip
```

The bundle contains the pinned BSB, TBESG and HebrewStrong inputs, the derived
canonical text, annotations, books and lexicon, provenance, checksums and the
offline rebuild instructions. See [`REBUILD.md`](REBUILD.md).

## Release assets

The signed release and its assets remain at:

https://github.com/kingdomtech777/corebible/releases/tag/v1.0.1

The site folder and source bundle are the two copies currently pinned on IPFS.
The site/data zips and git bundle are still GitHub-only.

## Verification

1. Open the web reader and confirm the status shows `… · signed ✓`.
2. Open the hash panel and compare `manifest root` with the value above.
3. Download the source bundle and check its SHA-256 against the value above.
4. Optionally rebuild offline from the source bundle and compare the roots; see
   [`REBUILD.md`](REBUILD.md).

## Permanence notes

- Pinata is one pin. It is a mirror, not a permanence guarantee.
- Add a second pinning provider or a Kubo node for redundancy.
- The GitHub release remains the authoritative signed distribution.
- OpenTimestamps on `release.json` is still pending.
- Never upload `keys/` or any private key. `site/keys/corebible.pub` is the
  public key and is safe to mirror.
