import { createComplexVector, mulInto, mul3Into, mulConj2Into } from "./complex.mjs";

export function bind2(a, b, stats) {
  const out = createComplexVector(a.re.length);
  return mulInto(out, a, b, stats);
}

export function bind3(a, b, c, stats) {
  const out = createComplexVector(a.re.length);
  return mul3Into(out, a, b, c, stats);
}

export function encodeTriple(s, r, o, stats) {
  return bind3(s, r, o, stats);
}

export function retrieveObject(memory, s, r, stats) {
  const out = createComplexVector(memory.re.length);
  return mulConj2Into(out, memory, s, r, stats);
}
