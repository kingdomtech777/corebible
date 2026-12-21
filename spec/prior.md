# CB-PRIOR/1 — shared order-1 prior

The prior is a small shared model that removes part of the per-book cold start
without making books depend on each other's streams. Every book still has its
own range-coded shard; the prior is a shared dependency like the dictionary.

## 1. Format

`dist/prior.cbp.gz` is the gzip of:

```
"CBP1"
maxSuccessors        LEB128
contextCount         LEB128
repeat contextCount times:
  contextRank        LEB128
  successorCount     LEB128 (1..maxSuccessors)
  successorRank      LEB128 × successorCount
```

Successors are listed in descending frequency. Their initial counts are
`maxSuccessors - i` for the i-th successor (4, 3, 2, 1 for the current model).
The counts are priors, not corpus totals; they give every book a sensible
head start without overwhelming its own adaptation.

## 2. Building

`buildPrior(books, dictionary, {contexts: 2048, successors: 4})`:

1. tokenize every verse in canonical order;
2. count within-book bigrams (`previous token → next token`), resetting at each
   book boundary to match the codec;
3. select the 2,048 contexts with the highest total frequency;
4. keep each context's top 4 successors (frequency desc, rank asc tie-break).

The model is a derived layer from the CC0 BSB text. It is not a copy of the
source and adds no new attribution requirement.

## 3. Priming semantics

Before encoding or decoding a book, both sides:

1. clone the prior maps (never mutate the shared prior);
2. use those counts as the initial PPM contexts;
3. code the book's tokens, updating contexts independently.

The first token of a book is still order-0. At the end of the book the contexts
are discarded.

The book header includes the prior's plaintext SHA-256 (`priorHash`). A decoder
refuses to decode a shard with a nonzero `priorHash` unless it has the matching
prior; a shard with an all-zero hash expects no prior.

## 4. Published artifact

```json
{
  "codec": "CBP1",
  "contexts": 2048,
  "successors": 4,
  "sha256": "ad312c…",
  "artifact": "91fbe0…",
  "artifactBytes": 10607,
  "compression": "gzip",
  "cid": "bafkreier…"
}
```

Measured: 15,055 bytes raw / **10,607 bytes gzip**. It saves about **20.9 KB**
of book-shard bytes, for a net **~10.3 KB** after paying for the prior itself.

## 5. Why not a full global checkpoint

A full PPM model snapshot at every book boundary is much larger than the 46 KB
that a single global stream saves. The shared prior is the compact option that
preserves independent book shards. Grouping books into larger streams or using
one global stream recovers more size but gives up per-book fetch/verification.
