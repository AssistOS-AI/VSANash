import test from "node:test";
import assert from "node:assert/strict";

import { cosineSim, createComplexVector, addScaledInto } from "../../src/vsa/complex.mjs";
import { makeUnitarySymbol } from "../../src/vsa/symbols.mjs";

test("cosine similarity is 1 for identical vectors", () => {
  const v = makeUnitarySymbol({ seed: "test", id: "a", D: 256 });
  const sim = cosineSim(v, v);
  assert.ok(Math.abs(sim - 1) < 1e-10, `Expected 1, got ${sim}`);
});

test("cosine similarity is 0 for orthogonal random vectors (expected near-zero)", () => {
  // Two different random unitary vectors should have near-zero similarity
  const v1 = makeUnitarySymbol({ seed: "test", id: "a", D: 512 });
  const v2 = makeUnitarySymbol({ seed: "test", id: "b", D: 512 });
  const sim = cosineSim(v1, v2);
  // For high-D random vectors, similarity concentrates around 0 with std ~1/sqrt(D)
  // With D=512, expect |sim| < 0.1 with high probability
  assert.ok(Math.abs(sim) < 0.2, `Expected near-zero similarity, got ${sim}`);
});

test("cosine similarity is stable under small perturbations", () => {
  const v1 = makeUnitarySymbol({ seed: "test", id: "a", D: 256 });
  const v2 = { re: v1.re.slice(), im: v1.im.slice() };

  // Add tiny noise (1e-10 scale)
  for (let i = 0; i < 256; i++) {
    v2.re[i] += 1e-10;
    v2.im[i] += 1e-10;
  }

  const sim = cosineSim(v1, v2);
  assert.ok(sim > 0.9999, `Expected similarity > 0.9999, got ${sim}`);
});

test("cosine similarity is symmetric", () => {
  const v1 = makeUnitarySymbol({ seed: "test", id: "x", D: 256 });
  const v2 = makeUnitarySymbol({ seed: "test", id: "y", D: 256 });
  const sim12 = cosineSim(v1, v2);
  const sim21 = cosineSim(v2, v1);
  assert.ok(Math.abs(sim12 - sim21) < 1e-14, `Symmetry violated: ${sim12} vs ${sim21}`);
});

test("cosine similarity handles zero vector gracefully", () => {
  const v1 = makeUnitarySymbol({ seed: "test", id: "a", D: 256 });
  const zero = createComplexVector(256);
  const sim = cosineSim(v1, zero);
  assert.equal(sim, 0, "Similarity with zero vector should be 0");
});

test("cosine similarity degrades gracefully with noise", () => {
  const D = 256;
  const v1 = makeUnitarySymbol({ seed: "test", id: "a", D });
  const noise = makeUnitarySymbol({ seed: "test", id: "noise", D });

  // Test various noise levels
  const noiseScales = [0.01, 0.1, 0.5, 1.0];
  let prevSim = 1.0;

  for (const scale of noiseScales) {
    const v2 = createComplexVector(D);
    addScaledInto(v2, v1, 1.0);
    addScaledInto(v2, noise, scale);

    const sim = cosineSim(v1, v2);
    assert.ok(sim < prevSim, `Similarity should decrease with more noise: scale=${scale}, sim=${sim}`);
    assert.ok(sim > 0, `Similarity should remain positive for additive noise: scale=${scale}`);
    prevSim = sim;
  }
});
