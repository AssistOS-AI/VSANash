import crypto from "node:crypto";

const UINT64_MASK = (1n << 64n) - 1n;

export function seedToUint64(seed, label) {
  const hash = crypto.createHash("sha256");
  hash.update(String(seed));
  hash.update("\0");
  hash.update(String(label));
  const digest = hash.digest();
  return digest.readBigUInt64LE(0);
}

export function createSplitMix64(seedUint64) {
  let state = BigInt.asUintN(64, seedUint64);
  return {
    nextUint64() {
      state = (state + 0x9e3779b97f4a7c15n) & UINT64_MASK;
      let z = state;
      z = (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n & UINT64_MASK;
      z = (z ^ (z >> 27n)) * 0x94d049bb133111ebn & UINT64_MASK;
      z = (z ^ (z >> 31n)) & UINT64_MASK;
      return z;
    },
    nextFloat01() {
      const u = this.nextUint64();
      return Number(u >> 11n) / (2 ** 53);
    }
  };
}
