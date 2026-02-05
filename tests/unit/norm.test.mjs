import test from "node:test";
import assert from "node:assert/strict";

import { norm, norm2, createComplexVector, mulInto, mul3Into } from "../../src/vsa/complex.mjs";
import { makeUnitarySymbol } from "../../src/vsa/symbols.mjs";

test("unitary symbol has norm sqrt(D) in frequency domain", () => {
  const D = 256;
  const v = makeUnitarySymbol({ seed: "test", id: "a", D });
  const n = norm(v);
  const expected = Math.sqrt(D);
  assert.ok(Math.abs(n - expected) < 1e-10, `Expected norm ${expected}, got ${n}`);
});

test("product of two unitary vectors is unitary (norm preserved)", () => {
  const D = 512;
  const a = makeUnitarySymbol({ seed: "test", id: "a", D });
  const b = makeUnitarySymbol({ seed: "test", id: "b", D });
  const c = createComplexVector(D);
  mulInto(c, a, b);

  const normA = norm(a);
  const normB = norm(b);
  const normC = norm(c);
  const expected = Math.sqrt(D);

  assert.ok(Math.abs(normA - expected) < 1e-10, `a norm: expected ${expected}, got ${normA}`);
  assert.ok(Math.abs(normB - expected) < 1e-10, `b norm: expected ${expected}, got ${normB}`);
  assert.ok(Math.abs(normC - expected) < 1e-10, `c=a*b norm: expected ${expected}, got ${normC}`);
});

test("triple binding preserves norm (product of three unitary vectors)", () => {
  const D = 256;
  const s = makeUnitarySymbol({ seed: "test", id: "subject", D });
  const r = makeUnitarySymbol({ seed: "test", id: "relation", D });
  const o = makeUnitarySymbol({ seed: "test", id: "object", D });
  const encoded = createComplexVector(D);
  mul3Into(encoded, s, r, o);

  const expected = Math.sqrt(D);
  const n = norm(encoded);
  assert.ok(Math.abs(n - expected) < 1e-10, `Triple binding norm: expected ${expected}, got ${n}`);
});

test("each frequency bin of unitary symbol has magnitude 1", () => {
  const D = 128;
  const v = makeUnitarySymbol({ seed: "test", id: "x", D });

  for (let i = 0; i < D; i++) {
    const mag2 = v.re[i] * v.re[i] + v.im[i] * v.im[i];
    assert.ok(Math.abs(mag2 - 1) < 1e-12, `Bin ${i}: expected magnitude^2 = 1, got ${mag2}`);
  }
});

test("binding preserves per-bin magnitude (both inputs unitary)", () => {
  const D = 128;
  const a = makeUnitarySymbol({ seed: "test", id: "a", D });
  const b = makeUnitarySymbol({ seed: "test", id: "b", D });
  const c = createComplexVector(D);
  mulInto(c, a, b);

  for (let i = 0; i < D; i++) {
    const mag2 = c.re[i] * c.re[i] + c.im[i] * c.im[i];
    assert.ok(Math.abs(mag2 - 1) < 1e-12, `Bin ${i}: expected magnitude^2 = 1, got ${mag2}`);
  }
});

test("norm2 equals sum of squared magnitudes", () => {
  const D = 64;
  const v = makeUnitarySymbol({ seed: "test", id: "v", D });
  const n2 = norm2(v);

  let manualSum = 0;
  for (let i = 0; i < D; i++) {
    manualSum += v.re[i] * v.re[i] + v.im[i] * v.im[i];
  }

  assert.ok(Math.abs(n2 - manualSum) < 1e-12, `norm2=${n2}, manual=${manualSum}`);
});
