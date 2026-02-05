import { createSplitMix64, seedToUint64 } from "../vsa/prng.mjs";

export function makeDeterministicRng(seed, label = "rng") {
  const prng = createSplitMix64(seedToUint64(seed, label));
  return () => prng.nextFloat01();
}

export function shuffleInPlace(array, rng) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}
