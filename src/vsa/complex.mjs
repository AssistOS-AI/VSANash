export function createComplexVector(D) {
  return { re: new Float64Array(D), im: new Float64Array(D) };
}

export function cloneComplexVector(v) {
  return { re: v.re.slice(), im: v.im.slice() };
}

export function copyInto(dst, src) {
  dst.re.set(src.re);
  dst.im.set(src.im);
  return dst;
}

export function addScaledInto(dst, src, scale = 1, stats) {
  const { re: dre, im: dim } = dst;
  const { re: sre, im: sim } = src;
  const D = dre.length;
  for (let i = 0; i < D; i++) {
    dre[i] += scale * sre[i];
    dim[i] += scale * sim[i];
  }
  if (stats) stats.complexAdd += D;
  return dst;
}

export function scaleInto(dst, src, scale = 1) {
  const { re: dre, im: dim } = dst;
  const { re: sre, im: sim } = src;
  const D = dre.length;
  for (let i = 0; i < D; i++) {
    dre[i] = scale * sre[i];
    dim[i] = scale * sim[i];
  }
  return dst;
}

export function mulInto(out, a, b, stats) {
  const { re: ore, im: oim } = out;
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const D = ore.length;
  for (let i = 0; i < D; i++) {
    const ar = are[i];
    const ai = aim[i];
    const br = bre[i];
    const bi = bim[i];
    ore[i] = ar * br - ai * bi;
    oim[i] = ar * bi + ai * br;
  }
  if (stats) stats.complexMul += D;
  return out;
}

export function mulConjInto(out, a, b, stats) {
  const { re: ore, im: oim } = out;
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const D = ore.length;
  for (let i = 0; i < D; i++) {
    const ar = are[i];
    const ai = aim[i];
    const br = bre[i];
    const bi = -bim[i];
    ore[i] = ar * br - ai * bi;
    oim[i] = ar * bi + ai * br;
  }
  if (stats) stats.complexMul += D;
  return out;
}

export function mul3Into(out, a, b, c, stats) {
  const { re: ore, im: oim } = out;
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const { re: cre, im: cim } = c;
  const D = ore.length;
  for (let i = 0; i < D; i++) {
    const ar = are[i];
    const ai = aim[i];
    const br = bre[i];
    const bi = bim[i];
    const cr = cre[i];
    const ci = cim[i];
    const abr = ar * br - ai * bi;
    const abi = ar * bi + ai * br;
    ore[i] = abr * cr - abi * ci;
    oim[i] = abr * ci + abi * cr;
  }
  if (stats) stats.complexMul += 2 * D;
  return out;
}

export function mulConj2Into(out, a, b, c, stats) {
  const { re: ore, im: oim } = out;
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const { re: cre, im: cim } = c;
  const D = ore.length;
  for (let i = 0; i < D; i++) {
    const ar = are[i];
    const ai = aim[i];
    const br = bre[i];
    const bi = -bim[i];
    const cr = cre[i];
    const ci = -cim[i];
    const abr = ar * br - ai * bi;
    const abi = ar * bi + ai * br;
    ore[i] = abr * cr - abi * ci;
    oim[i] = abr * ci + abi * cr;
  }
  if (stats) stats.complexMul += 2 * D;
  return out;
}

export function dotReal(a, b, stats) {
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const D = are.length;
  let sum = 0;
  for (let i = 0; i < D; i++) sum += are[i] * bre[i] + aim[i] * bim[i];
  if (stats) stats.dot += D;
  return sum;
}

export function norm2(a, stats) {
  return dotReal(a, a, stats);
}

export function norm(a, stats) {
  return Math.sqrt(norm2(a, stats));
}

export function cosineSim(a, b, stats) {
  const denom = Math.sqrt(norm2(a, stats) * norm2(b, stats));
  if (denom === 0) return 0;
  return dotReal(a, b, stats) / denom;
}

export function maxAbsDiff(a, b) {
  const { re: are, im: aim } = a;
  const { re: bre, im: bim } = b;
  const D = are.length;
  let max = 0;
  for (let i = 0; i < D; i++) {
    const dr = Math.abs(are[i] - bre[i]);
    const di = Math.abs(aim[i] - bim[i]);
    if (dr > max) max = dr;
    if (di > max) max = di;
  }
  return max;
}
