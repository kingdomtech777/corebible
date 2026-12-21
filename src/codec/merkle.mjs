// Merkle identities for the archive. Hash functions are injected so the same
// preimages are used by Node (sync crypto) and the browser (WebCrypto).

import { concatBytes, utf8 } from "./util.mjs";

export const TEXT_DOMAIN = "corebible/text/1";
export const MANIFEST_DOMAIN = "corebible/manifest/1";

function lengthPrefixed(bytes) {
  // 32-bit big-endian length; sufficient for any book and unambiguous.
  if (bytes.length > 0xffffffff) throw new Error("too large");
  const out = new Uint8Array(4 + bytes.length);
  out[0] = (bytes.length >>> 24) & 0xff;
  out[1] = (bytes.length >>> 16) & 0xff;
  out[2] = (bytes.length >>> 8) & 0xff;
  out[3] = bytes.length & 0xff;
  out.set(bytes, 4);
  return out;
}

export function bookLeafPreimage(usfm, canonicalBytes) {
  return concatBytes(
    utf8(TEXT_DOMAIN),
    new Uint8Array([0]),
    utf8(usfm),
    new Uint8Array([0]),
    lengthPrefixed(canonicalBytes),
  );
}

export function bookLeafHash(usfm, canonicalBytes, sha256) {
  return sha256(bookLeafPreimage(usfm, canonicalBytes));
}

export function merkleInternalPreimage(left, right) {
  return concatBytes(utf8(TEXT_DOMAIN), new Uint8Array([1]), left, right);
}

export function merkleRoot(leaves, sha256) {
  if (leaves.length === 0) throw new Error("empty merkle tree");
  let level = leaves.map((x) => Uint8Array.from(x));
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) {
        next.push(level[i]); // promote an odd final node
      } else {
        next.push(sha256(merkleInternalPreimage(level[i], level[i + 1])));
      }
    }
    level = next;
  }
  return level[0];
}

export function manifestPreimage(manifestWithoutRoot, canonicalJson) {
  return concatBytes(
    utf8(MANIFEST_DOMAIN),
    new Uint8Array([0]),
    lengthPrefixed(utf8(canonicalJson(manifestWithoutRoot))),
  );
}

export function manifestRoot(manifestWithoutRoot, sha256, canonicalJson) {
  return sha256(manifestPreimage(manifestWithoutRoot, canonicalJson));
}
