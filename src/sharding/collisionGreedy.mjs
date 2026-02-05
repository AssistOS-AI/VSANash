import { addScaledInto, copyInto, cosineSim, createComplexVector } from "../vsa/complex.mjs";
import { yieldToEventLoop } from "../util/async.mjs";

export async function buildCollisionGreedy({
  kb,
  facts,
  stats,
  loadPenalty = 0.0,
  onProgress = null,
  progressEvery = 1000,
  yieldEvery = 500
}) {
  const assignment = new Map();
  const y = createComplexVector(kb.D);
  const yPlus = createComplexVector(kb.D);

  for (let idx = 0; idx < facts.length; idx++) {
    const fact = facts[idx];
    const sVec = kb.getEntityVec(fact.s);
    const rVec = kb.getRelationVec(fact.r);
    const oVec = kb.getEntityVec(fact.o);
    const w = fact.weight ?? 1;

    let bestShard = 0;
    let bestScore = -Infinity;

    for (let shardId = 0; shardId < kb.shardCount; shardId++) {
      const shard = kb.shards[shardId];
      shard.factMemory.retrieve(y, sVec, rVec, stats);
      copyInto(yPlus, y);
      addScaledInto(yPlus, oVec, w, stats);
      const own = cosineSim(yPlus, oVec, stats);
      const score = own - loadPenalty * shard.factCount;
      if (score > bestScore) {
        bestScore = score;
        bestShard = shardId;
      }
    }

    assignment.set(fact.fact_id, bestShard);
    kb.addFactToShard(fact, bestShard, stats);

    if (onProgress && (idx + 1) % progressEvery === 0) {
      onProgress({ phase: "build", done: idx + 1, total: facts.length });
    }
    if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
  }

  return { assignment };
}
