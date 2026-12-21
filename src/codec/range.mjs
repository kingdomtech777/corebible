// LZMA-style 32-bit range coder. Integer-only and deterministic, so the same
// JavaScript runs in Node and in the browser.

export class RangeEncoder {
  constructor() {
    this.low = 0;
    this.range = 0xffffffff;
    this.cache = 0;
    this.cacheSize = 1;
    this.out = [];
  }

  shiftLow() {
    const low32 = this.low >>> 0;
    const carry = this.low >= 0x100000000 ? 1 : 0;
    if (low32 < 0xff000000 || carry === 1) {
      let temp = this.cache;
      do {
        this.out.push((temp + carry) & 0xff);
        temp = 0xff;
      } while (--this.cacheSize !== 0);
      this.cache = (low32 >>> 24) & 0xff;
    }
    this.cacheSize++;
    this.low = (low32 & 0xffffff) * 256;
  }

  // prob is the 11-bit probability of a zero bit (1..2047).
  encodeBit(prob, bit) {
    const bound = (this.range >>> 11) * prob;
    if (bit === 0) {
      this.range = bound;
    } else {
      this.low += bound;
      this.range -= bound;
    }
    while (this.range < 0x01000000) {
      this.range = (this.range * 256) >>> 0;
      this.shiftLow();
    }
  }

  // Multi-symbol interval [cum, cum+freq) out of total.
  encodeSymbol(cum, freq, total) {
    if (total <= 0 || freq <= 0 || cum < 0 || cum + freq > total) {
      throw new Error("bad symbol interval");
    }
    const r = Math.floor(this.range / total);
    if (r === 0) throw new Error("range too small");
    this.range = r * total;
    this.low += r * cum;
    this.range = r * freq;
    while (this.range < 0x01000000) {
      this.range = (this.range * 256) >>> 0;
      this.shiftLow();
    }
  }

  finish() {
    for (let i = 0; i < 5; i++) this.shiftLow();
    return Uint8Array.from(this.out);
  }
}

export class RangeDecoder {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
    this.range = 0xffffffff;
    this.code = 0;
    for (let i = 0; i < 5; i++) {
      this.code = ((this.code * 256) + this.readByte()) >>> 0;
    }
  }

  readByte() {
    return this.pos < this.bytes.length ? this.bytes[this.pos++] : 0;
  }

  // prob is the 11-bit probability of a zero bit (1..2047).
  decodeBit(prob) {
    const bound = (this.range >>> 11) * prob;
    let bit;
    if (this.code < bound) {
      this.range = bound;
      bit = 0;
    } else {
      this.code -= bound;
      this.range -= bound;
      bit = 1;
    }
    while (this.range < 0x01000000) {
      this.range = (this.range * 256) >>> 0;
      this.code = ((this.code * 256) + this.readByte()) >>> 0;
    }
    return bit;
  }

  // Returns a value in [0, total). Call consume(cum, freq) once the matching
  // interval is known.
  decodeTarget(total) {
    if (total <= 0) throw new Error("bad total");
    const r = Math.floor(this.range / total);
    if (r === 0) throw new Error("range too small");
    this.r = r;
    this.range = r * total;
    return Math.floor(this.code / r);
  }

  consume(cum, freq) {
    const r = this.r;
    if (freq <= 0 || cum < 0) throw new Error("bad interval");
    this.code -= r * cum;
    this.range = r * freq;
    while (this.range < 0x01000000) {
      this.range = (this.range * 256) >>> 0;
      this.code = ((this.code * 256) + this.readByte()) >>> 0;
    }
  }
}
