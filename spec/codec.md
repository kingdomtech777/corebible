# CB-DICT/1 and CB-BOOK/5 — dictionary and book codec

## 1. Dictionary `CBD1`

All books in an edition share one dictionary, published as `dictionary.cbd.gz` (gzip of the bytes below).

```
"CBD1"
count                       (LEB128)
repeat count times:
  tokenLength               (LEB128, 1..4096)
  token                     (UTF-8 bytes)
  frequency                 (LEB128, >= 1)
```

- Tokens are ordered by descending frequency, then by UTF-8 byte order.
- Rank = index in this list; rank is the codec alphabet.
- The frequencies are the static order-0 distribution for every book.
- `dictionary.sha256` = SHA-256 of the uncompressed `CBD1` bytes.
- `dictionary.artifact` = SHA-256 of the gzip file.
- The gzip file is served as raw bytes; the renderer decompresses it explicitly.

Decoder requirements:

- reject a wrong magic, a count outside `1..2^24`, a zero-length token, a non-positive frequency, or trailing bytes;
- reject duplicate tokens.

## 2. Book header `CBB5`

```
"CBB5"
version                    u8 = 5
usfm                       [3] ASCII bytes
flags                      u8 = 0 (reserved)
spacingId                  u8 (1 = kjv/1, 2 = bsb/1)
dictCount                  LEB128
priorHash                  [32] bytes (all zero when no prior)
canonicalLeafHash          [32] bytes
canonicalBytesLength       LEB128
verseCount                 LEB128
tokenCount[verseCount]     LEB128 each, >= 1
exceptionCount             LEB128
exceptions[exceptionCount] { verseIndex LEB128, tokenIndex LEB128, joinBit u8 }
streamLength               LEB128
stream                     streamLength bytes
```

The chapter/verse references are **not** stored per verse. The manifest's `structure` array (verses per chapter) supplies them. The shard's verse count must equal the sum of `structure`.

## 3. Encoding a book

Inputs: `usfm`, ordered verses `{c, v, text}`, `structure`, prepared dictionary, canonical leaf hash.

1. Validate `structure`, verse count and references.
2. Build a Fenwick tree over the dictionary frequencies.
3. Clone the shared prior maps (if any) into the book's PPM contexts.
4. For each verse:
   1. tokenize the text with the `CB-TEXT/1` rule;
   2. compute the actual space-before bits and compare them with the selected
      spacing profile; record only the mismatches as exceptions;
   3. verify `renderTokens(tokens, profile, exceptions) === text`;
   4. for each token rank:
      - first token of the book: encode at order-0;
      - otherwise: encode with the order-1 PPM context of the previous token;
      - update the context;
   4. record the token count.
5. Build the header (including the prior hash) and append the range-coded stream.
6. Return the shard bytes and the canonical bytes.

The encoder **must** refuse to emit a shard if the spacing check fails.

## 4. Decoding a book

1. Parse and validate the header; reject on magic/version/flags, dictionary count, truncation, trailing bytes, or a verse/token count that exceeds the limits.
2. Read `priorHash`; if nonzero, require the matching prior and clone its maps
   into the PPM contexts; if zero, require no prior.
3. Read `tokenCount` for every verse and the spacing exception list.
4. Build the same Fenwick tree from the dictionary counts.
5. For each verse, decode that many token ranks:
   - first token of the book: order-0;
   - otherwise: order-1 PPM with the previous token as context;
6. Render the verse text with the spacing profile and that verse's exceptions.
7. Rebuild the canonical book bytes and check their length.
8. The caller recomputes the leaf hash and compares it with the header and manifest.

Limits (fail closed): `verseCount <= 100000`, each token count `> 0`, exceptionCount `<= totalTokens`, dictionary count `<= 2^24`, token length `<= 4096`, canonical bytes length must match the header, no trailing bytes.

## 5. Order-0 model

The order-0 distribution is exactly the dictionary frequencies. A Fenwick tree provides:

- `prefix(rank)` — sum of frequencies before `rank`;
- `find(target)` — the symbol whose cumulative interval contains `target`;
- total = sum of all frequencies.

No order-0 counts are stored in the book shard and none are updated during coding.

## 6. Order-1 PPM (PPM-C)

State: `contexts: Map<previousRank, Map<tokenRank, count>>`, reset at the start of each book.

For a token with previous rank `p`:

```
ctx = contexts[p]
if ctx is absent:
    code token at order-0
    contexts[p] = { token: 1 }
else:
    sum      = Σ counts in ctx
    distinct = |ctx|
    total    = sum + distinct
    if token ∈ ctx:
        code token in [cum, cum+count) / total
        count[token] += 1
    else:
        code escape in [sum, sum+distinct) / total
        code token at order-0
        ctx[token] = 1
```

The decoder mirrors this exactly. `Map` insertion order is used for the cumulative scan; because both sides insert symbols in the same order, it is deterministic.

## 7. Range coder

32-bit, integer-only, LZMA-style carry handling.

Binary:

```
encodeBit(prob, bit)
  bound = (range >>> 11) * prob
  bit == 0: range = bound
  bit == 1: low += bound; range -= bound
  while range < 2^24: range <<= 8; shiftLow()
```

Multi-symbol:

```
encodeSymbol(cum, freq, total)
  r = floor(range / total)
  range = r * total
  low += r * cum
  range = r * freq
  renormalize

decodeTarget(total)
  r = floor(range / total)
  range = r * total
  return floor(code / r)

consume(cum, freq)
  code -= r * cum
  range = r * freq
  renormalize
```

Both encoder and decoder truncate the range to `r * total` before coding the interval, which guarantees `decodeTarget` returns a value in `[0, total)`.

## 8. Spacing

Spacing is a profile plus a small exception list:

- `kjv/1`: no space before `. , ; : ! ? ) ] } ’ ” —`, no space after `( [ { ‘ “`;
- `bsb/1`: the same, but em dashes may carry their surrounding spaces;
- otherwise one space.

The encoder computes the actual space-before bit for every token, compares it
with the profile, and stores only the mismatches. The KJV has zero exceptions;
BSB Jonah has two (its em-dash styles differ between verses). The decoder
applies the profile and then the exceptions, so the text is exact without
storing a full join bitstream.

## 9. Why this codec

- **PPM order-1** captures most of the gain available from word context; it is robust when contexts are sparse because every miss falls back to the static corpus distribution.
- A static order-0 base means a short book starts at corpus entropy, not at a 14-bit uniform code.
- Per-book contexts reset, so every shard is independently decodable with only the shared dictionary.
- No trained model file, no floating point, and a decoder that is a few kilobytes of JavaScript.

Measured on the BSB core and legacy comparisons:

| Corpus | Tokens | Shards | Dictionary | Exceptions |
|---|---:|---:|---:|---:|
| **BSB, all 66 books** | **843,300** | **804,496 B** | **77,028 B gzip + 10,607 B prior** | **900** |
| KJV, all 66 books (legacy) | 914,859 | 832,134 B | 66,272 B gzip | 0 |
| BSB Jonah | 1,460 | 1,412 B | — | 2 |

BSB: 16,040 dictionary tokens; 2,048 prior contexts / 4 successors; canonical
text 4,176,402 B; text core 945,825 B including manifest and prior; text root
`d0430155…`. KJV legacy numbers depend on the current codec and are not part of
the default build.

## 10. Test vectors

The repository's tests cover:

- binary and multi-symbol range-coder round trips;
- dictionary round trip;
- synthetic PPM round trip;
- BSB Genesis, Jonah and Matthew encode/decode and leaf hashes;
- BSB spacing profile + exceptions over all 31,086 verses;
- the omitted-verse versification gap (Matthew 17:21 absent, 17:22 present);
- prior priming: a prior-requiring shard fails without the matching prior, and
  the shared prior round-trips;
- tampered, truncated and wrong-dictionary shards fail closed.

`tools/verify.mjs` additionally recomputes the manifest root, textRoot, dictionary hashes and layer hashes.
