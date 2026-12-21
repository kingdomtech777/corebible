# Arweave mirror for CoreBible v1.0.1

Arweave is the best fit for the parts that must survive independently of
GitHub and IPFS pinning. It is pay-once storage rather than a renewable pin:
the upload is bundled into an Arweave transaction and paid for from Turbo
credits.

This guide uploads:

1. `corebible-sources-v1.0.1.zip` — the pinned sources, derived audit files and
   offline rebuild instructions.
2. `site/` — the signed static site, uploaded as a folder with an Arweave path
   manifest so it is browsable.
3. Optionally the release zips and git bundle.

The site folder already contains the manifest, dictionary, shards, layers and
`release.json`; the source bundle is the piece that is not inside `site/`.

## Cost

Turbo prices are quoted live and move with the market. At the time of writing:

| Upload | Size | Estimate |
|---|---:|---:|
| Source bundle | 10,798,877 B | about $0.36 |
| Site folder | 4,108,183 B | about $0.14 |
| Source + site | ~14.9 MB | about $0.50 |
| All release zips + site + bundle | ~27 MB | about $0.90 |

Check before uploading:

```bash
npx -y @ardrive/turbo-sdk@2.2.0 fiat-estimate --byte-count 14900000 -c usd
```

Turbo has a small free allowance (files below roughly 105 KiB and a limited
lifetime allowance), but top up a few dollars so the source bundle is covered.
The card top-up minimum is $5 USD. Turbo deducts an infrastructure fee from the
payment and credits expire after 12 months, so buy only what you will use.

## 1. Create a dedicated wallet

Do this outside the repository. The JWK file is a private key.

```bash
mkdir -p ~/.corebible
chmod 700 ~/.corebible
npx -y @permaweb/wallet > ~/.corebible/arweave-wallet.json
chmod 600 ~/.corebible/arweave-wallet.json
```

Never commit this file, paste it into chat, or upload it anywhere. Back it up
offline; without it you cannot manage the wallet, although the uploaded data
remains public and addressable by transaction ID.

## 2. Top up Turbo credits

```bash
npx -y @ardrive/turbo-sdk@2.2.0 top-up \
  -w ~/.corebible/arweave-wallet.json \
  -v 5 -c usd
```

Follow the payment link or prompt. Then check:

```bash
npx -y @ardrive/turbo-sdk@2.2.0 balance \
  -w ~/.corebible/arweave-wallet.json
```

Credits are attached to the wallet address and are used by the uploads below.

## 3. Upload the source bundle

Run from the repository root, where `corebible-sources-v1.0.1.zip` exists:

```bash
npx -y @ardrive/turbo-sdk@2.2.0 upload-file \
  -w ~/.corebible/arweave-wallet.json \
  -f corebible-sources-v1.0.1.zip \
  --tags App-Name CoreBible Release v1.0.1 Type source-bundle \
  --show-progress | tee ~/.corebible/arweave-source.json
```

The response contains an `id`. That is the Arweave transaction ID for the
source bundle. The file is retrievable at:

```
https://arweave.net/<SOURCE_TXID>
https://turbo-gateway.com/<SOURCE_TXID>
```

## 4. Upload the site folder

```bash
npx -y @ardrive/turbo-sdk@2.2.0 upload-folder \
  -w ~/.corebible/arweave-wallet.json \
  -f site \
  --index-file index.html \
  --tags App-Name CoreBible Release v1.0.1 Type site \
  --show-progress | tee ~/.corebible/arweave-site.json
```

The response contains `fileResponses` for the individual files and
`manifestResponse.id` for the path manifest. The **manifest ID** is the
browsable site root:

```
https://arweave.net/<MANIFEST_ID>/
https://turbo-gateway.com/<MANIFEST_ID>/
```

`arweave.net` can lag while the transaction is mined and indexed; try
`turbo-gateway.com` first, then retry.

## 5. Optional: upload the release zips and git bundle

```bash
for f in corebible-data-v1.0.1.zip corebible-site-v1.0.1.zip corebible-v1.0.1.bundle; do
  npx -y @ardrive/turbo-sdk@2.2.0 upload-file \
    -w ~/.corebible/arweave-wallet.json \
    -f "$f" \
    --tags App-Name CoreBible Release v1.0.1 Type release-asset \
    --show-progress
done
```

The site folder already contains everything in `corebible-site-v1.0.1.zip` and
`corebible-data-v1.0.1.zip`, so these are convenience copies, not requirements.

## 6. Verify the uploads

Download the source bundle back and compare its hash:

```bash
curl -fL -o /tmp/ar-source.zip \
  'https://arweave.net/<SOURCE_TXID>'
sha256sum /tmp/ar-source.zip
```

Expected:

```
32b521659629164850c78b64a042385925aac8e962187e2d6969724d04ef1b1c
```

For the site, open:

```
https://turbo-gateway.com/<MANIFEST_ID>/
```

Confirm:

- the status shows `Verified … signed ✓`;
- the hash panel shows `manifest root` `f55bc70b…`;
- the chapter navigation and `#GEN/2` deep link work;
- a Strong's number opens its entry.

## 7. Record the transaction IDs

Add them to `MIRRORS.md`, `RELEASE_NOTES.md` and the GitHub release body.
Record:

- source bundle txid and URL;
- site manifest ID and URL;
- any optional asset txids;
- the date and the SHA-256 of each file.

Arweave transaction IDs are not SHA-256 hashes of the file. Always verify by
downloading and hashing, or by opening the site and checking the manifest root.

## 8. Security and permanence notes

- The wallet JWK is a private key. Keep it outside the repository and never
  share it.
- Arweave uploads are permanent and non-refundable. Verify the local artifacts
  before uploading; a mistaken upload cannot be deleted.
- Do not upload `keys/` or any private signing key. The site contains only
  `keys/corebible.pub`, which is public.
- Arweave is a strong permanence layer but not a mathematical guarantee. Keep
  GitHub, IPFS and the source bundle as independent copies.
- The source bundle includes the CC BY 4.0 attribution for STEPBible TBESG and
  Open Scriptures HebrewStrong, so redistribution on Arweave preserves the
  required notices.

## Alternative: ArDrive web app

If you prefer not to use the CLI, the ArDrive web app at
https://app.ardrive.io/ can create a wallet, accept a card top-up and upload
files or folders. Use the same verification steps: download the source bundle
and check its SHA-256, and open the site manifest to check `signed ✓` and the
manifest root. The CLI is recommended because the exact bytes and output are
easier to record.
