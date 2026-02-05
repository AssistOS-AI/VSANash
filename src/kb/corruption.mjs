import { cloneComplexVector, createComplexVector } from "../vsa/complex.mjs";
import { fftInPlace, ifftInPlace } from "../vsa/fft.mjs";

export function corruptFreqDrop(vec, dropRate, rng) {
  if (dropRate <= 0) return cloneComplexVector(vec);
  if (dropRate >= 1) return createComplexVector(vec.re.length);
  const out = cloneComplexVector(vec);
  const D = out.re.length;
  for (let i = 0; i < D; i++) {
    if (rng() < dropRate) {
      out.re[i] = 0;
      out.im[i] = 0;
    }
  }
  return out;
}

export function corruptTimeMask(vec, maskRate, rng, stats) {
  if (maskRate <= 0) return cloneComplexVector(vec);
  if (maskRate >= 1) return createComplexVector(vec.re.length);

  const re = vec.re.slice();
  const im = vec.im.slice();
  ifftInPlace(re, im, stats);

  const D = re.length;
  for (let i = 0; i < D; i++) {
    if (rng() < maskRate) {
      re[i] = 0;
      im[i] = 0;
    }
  }

  fftInPlace(re, im, stats);
  return { re, im };
}
