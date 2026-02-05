import test from "node:test";
import assert from "node:assert/strict";

import { createComplexVector, maxAbsDiff, mulConjInto, mulInto } from "../../src/vsa/complex.mjs";
import { makeUnitarySymbol } from "../../src/vsa/symbols.mjs";

test("binding then unbinding with a unitary key recovers the original vector", () => {
  const D = 256;
  const a = makeUnitarySymbol({ seed: "seed", id: "a", D });
  const b = makeUnitarySymbol({ seed: "seed", id: "b", D });
  const c = createComplexVector(D);
  mulInto(c, a, b);

  const recovered = createComplexVector(D);
  mulConjInto(recovered, c, b);

  const diff = maxAbsDiff(recovered, a);
  assert.ok(diff < 1e-10);
});
