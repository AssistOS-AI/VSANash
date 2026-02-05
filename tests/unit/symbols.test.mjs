import test from "node:test";
import assert from "node:assert/strict";

import { makeUnitarySymbol } from "../../src/vsa/symbols.mjs";

test("makeUnitarySymbol is deterministic for same seed+id", () => {
  const a = makeUnitarySymbol({ seed: "seed", id: "e:paris", D: 256 });
  const b = makeUnitarySymbol({ seed: "seed", id: "e:paris", D: 256 });
  assert.equal(a.re.length, 256);
  for (let i = 0; i < 256; i++) {
    assert.equal(a.re[i], b.re[i]);
    assert.equal(a.im[i], b.im[i]);
  }
});

test("makeUnitarySymbol is unit-magnitude in frequency bins", () => {
  const v = makeUnitarySymbol({ seed: "seed", id: "e:x", D: 512 });
  for (let i = 0; i < v.re.length; i++) {
    const mag2 = v.re[i] * v.re[i] + v.im[i] * v.im[i];
    assert.ok(Math.abs(mag2 - 1) < 1e-12);
  }
});
