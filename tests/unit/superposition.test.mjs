import test from "node:test";
import assert from "node:assert/strict";

import { makeUnitarySymbol } from "../../src/vsa/symbols.mjs";
import { mul3Into, mulConj2Into, addScaledInto, createComplexVector, cosineSim } from "../../src/vsa/complex.mjs";

test("superposition of 5 facts allows retrieval with high similarity", () => {
  const D = 512;
  const seed = "superposition-test";

  // Create 5 facts
  const facts = [];
  for (let i = 0; i < 5; i++) {
    facts.push({
      s: makeUnitarySymbol({ seed, id: `s${i}`, D }),
      r: makeUnitarySymbol({ seed, id: `r${i}`, D }),
      o: makeUnitarySymbol({ seed, id: `o${i}`, D })
    });
  }

  // Superpose all encoded facts into memory
  const memory = createComplexVector(D);
  for (const f of facts) {
    const enc = createComplexVector(D);
    mul3Into(enc, f.s, f.r, f.o);
    addScaledInto(memory, enc, 1);
  }

  // Verify each fact can be retrieved with reasonable similarity
  // With 5 facts in D=512, expected similarity ~1/sqrt(5) = 0.45, with some variance
  const y = createComplexVector(D);
  for (let i = 0; i < facts.length; i++) {
    const f = facts[i];
    mulConj2Into(y, memory, f.s, f.r);
    const sim = cosineSim(y, f.o);
    assert.ok(sim > 0.35, `Fact ${i}: expected similarity > 0.35, got ${sim}`);
  }
});

test("superposition of 10 facts still allows retrieval with moderate similarity", () => {
  const D = 512;
  const seed = "superposition-10";

  const facts = [];
  for (let i = 0; i < 10; i++) {
    facts.push({
      s: makeUnitarySymbol({ seed, id: `s${i}`, D }),
      r: makeUnitarySymbol({ seed, id: `r${i}`, D }),
      o: makeUnitarySymbol({ seed, id: `o${i}`, D })
    });
  }

  const memory = createComplexVector(D);
  for (const f of facts) {
    const enc = createComplexVector(D);
    mul3Into(enc, f.s, f.r, f.o);
    addScaledInto(memory, enc, 1);
  }

  // With 10 facts, expected similarity ~1/sqrt(10) = 0.316, allow some margin
  const y = createComplexVector(D);
  let minSim = 1;
  for (const f of facts) {
    mulConj2Into(y, memory, f.s, f.r);
    const sim = cosineSim(y, f.o);
    if (sim < minSim) minSim = sim;
    assert.ok(sim > 0.25, `Expected similarity > 0.25 for 10-fact superposition, got ${sim}`);
  }
});

test("superposition degrades gracefully as load increases", () => {
  const D = 512;
  const seed = "degradation-test";

  const loadLevels = [1, 5, 10, 20, 50];
  const avgSims = [];

  for (const load of loadLevels) {
    const facts = [];
    for (let i = 0; i < load; i++) {
      facts.push({
        s: makeUnitarySymbol({ seed, id: `s${i}`, D }),
        r: makeUnitarySymbol({ seed, id: `r${i}`, D }),
        o: makeUnitarySymbol({ seed, id: `o${i}`, D })
      });
    }

    const memory = createComplexVector(D);
    for (const f of facts) {
      const enc = createComplexVector(D);
      mul3Into(enc, f.s, f.r, f.o);
      addScaledInto(memory, enc, 1);
    }

    const y = createComplexVector(D);
    let sumSim = 0;
    for (const f of facts) {
      mulConj2Into(y, memory, f.s, f.r);
      sumSim += cosineSim(y, f.o);
    }
    avgSims.push(sumSim / facts.length);
  }

  // Verify monotonic degradation
  for (let i = 1; i < avgSims.length; i++) {
    assert.ok(
      avgSims[i] <= avgSims[i - 1] + 0.05, // allow small noise
      `Expected degradation: load=${loadLevels[i]}, sim=${avgSims[i]} should be <= prev=${avgSims[i - 1]}`
    );
  }
});

test("retrieved vector is closer to correct object than to random distractors", () => {
  const D = 512;
  const seed = "cleanup-test";
  const numFacts = 5;
  const numDistractors = 20;

  // Create facts
  const facts = [];
  for (let i = 0; i < numFacts; i++) {
    facts.push({
      s: makeUnitarySymbol({ seed, id: `s${i}`, D }),
      r: makeUnitarySymbol({ seed, id: `r${i}`, D }),
      o: makeUnitarySymbol({ seed, id: `o${i}`, D })
    });
  }

  // Create distractors
  const distractors = [];
  for (let i = 0; i < numDistractors; i++) {
    distractors.push(makeUnitarySymbol({ seed, id: `distractor${i}`, D }));
  }

  // Build memory
  const memory = createComplexVector(D);
  for (const f of facts) {
    const enc = createComplexVector(D);
    mul3Into(enc, f.s, f.r, f.o);
    addScaledInto(memory, enc, 1);
  }

  // For each fact, verify correct object scores higher than all distractors
  const y = createComplexVector(D);
  for (let i = 0; i < facts.length; i++) {
    const f = facts[i];
    mulConj2Into(y, memory, f.s, f.r);
    const correctSim = cosineSim(y, f.o);

    let maxDistractorSim = -Infinity;
    for (const d of distractors) {
      const dSim = cosineSim(y, d);
      if (dSim > maxDistractorSim) maxDistractorSim = dSim;
    }

    assert.ok(
      correctSim > maxDistractorSim,
      `Fact ${i}: correct=${correctSim}, best distractor=${maxDistractorSim}`
    );
  }
});

test("weighted superposition respects weights", () => {
  const D = 512;
  const seed = "weighted-test";

  const s = makeUnitarySymbol({ seed, id: "s", D });
  const r = makeUnitarySymbol({ seed, id: "r", D });
  const o1 = makeUnitarySymbol({ seed, id: "o1", D });
  const o2 = makeUnitarySymbol({ seed, id: "o2", D });

  // Encode with different weights
  const enc1 = createComplexVector(D);
  const enc2 = createComplexVector(D);
  mul3Into(enc1, s, r, o1);
  mul3Into(enc2, s, r, o2);

  const memory = createComplexVector(D);
  addScaledInto(memory, enc1, 3.0); // weight 3
  addScaledInto(memory, enc2, 1.0); // weight 1

  const y = createComplexVector(D);
  mulConj2Into(y, memory, s, r);

  const sim1 = cosineSim(y, o1);
  const sim2 = cosineSim(y, o2);

  // o1 should have higher similarity due to higher weight
  assert.ok(sim1 > sim2, `Weighted: o1 sim=${sim1} should be > o2 sim=${sim2}`);
});
