import test from "node:test";
import assert from "node:assert/strict";

import { SymbolSpace } from "../../src/kb/SymbolSpace.mjs";
import { ShardedKB } from "../../src/kb/ShardedKB.mjs";
import { OpStats } from "../../src/vsa/stats.mjs";

test("single-memory retrieval returns the stored object under low load", () => {
  const D = 512;
  const entities = Array.from({ length: 200 }, (_, i) => `e:e${i}`);
  const relations = Array.from({ length: 6 }, (_, i) => `r:r${i}`);
  const seed = "unit-test";

  const entitySpace = new SymbolSpace({ seed, D, ids: entities });
  const relationSpace = new SymbolSpace({ seed, D, ids: relations });
  const kb = new ShardedKB({ D, shardCount: 1, entitySpace, relationSpace });

  const rng = (() => {
    let x = 123456789;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 2 ** 32;
    };
  })();

  const facts = [];
  const used = new Set();
  while (facts.length < 50) {
    const s = entities[Math.floor(rng() * entities.length)];
    const r = relations[Math.floor(rng() * relations.length)];
    const key = `${s}\0${r}`;
    if (used.has(key)) continue;
    used.add(key);
    const o = entities[Math.floor(rng() * entities.length)];
    facts.push({ fact_id: `f${facts.length}`, s, r, o, weight: 1.0 });
  }

  const stats = new OpStats();
  for (const f of facts) kb.addFactToShard(f, 0, stats);

  let hits = 0;
  for (const f of facts) {
    const ranking = kb.answerSingleHop({ sId: f.s, rId: f.r, topM: 1, topK: 5, stats });
    if (ranking.some((x) => x.id === f.o)) hits += 1;
  }

  assert.ok(hits / facts.length >= 0.9);
});
