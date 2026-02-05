import { makeDeterministicRng } from "../util/random.mjs";

export function makeBipolarSymbol({ seed, id, D }) {
  const rng = makeDeterministicRng(seed, `bipolar:${id}`);
  const v = new Int8Array(D);
  for (let i = 0; i < D; i++) v[i] = rng() < 0.5 ? -1 : 1;
  return v;
}

