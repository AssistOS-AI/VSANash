import { createComplexVector } from "./complex.mjs";
import { createSplitMix64, seedToUint64 } from "./prng.mjs";

export function makeUnitarySymbol({ seed, id, D }) {
  if (!Number.isInteger(D) || D < 2) throw new Error(`D must be an integer >= 2, got ${D}`);
  if (D % 2 !== 0) throw new Error(`D must be even to enforce conjugate symmetry, got ${D}`);

  const out = createComplexVector(D);
  const prng = createSplitMix64(seedToUint64(seed, id));

  out.re[0] = 1;
  out.im[0] = 0;

  const half = D / 2;
  for (let k = 1; k < half; k++) {
    const theta = 2 * Math.PI * prng.nextFloat01();
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    out.re[k] = c;
    out.im[k] = s;
    const k2 = D - k;
    out.re[k2] = c;
    out.im[k2] = -s;
  }

  out.re[half] = 1;
  out.im[half] = 0;

  return out;
}
