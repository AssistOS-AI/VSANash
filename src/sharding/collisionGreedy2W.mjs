import { addScaledInto, copyInto, cosineSim, createComplexVector } from "../vsa/complex.mjs";
import { yieldToEventLoop } from "../util/async.mjs";

export async function buildCollisionGreedy2W({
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

    let bestShardA = 0;
    let bestShardB = kb.shardCount > 1 ? 1 : 0;
    let bestScoreA = -Infinity;
    let bestScoreB = -Infinity;

    for (let shardId = 0; shardId < kb.shardCount; shardId++) {
      const shard = kb.shards[shardId];
      shard.factMemory.retrieve(y, sVec, rVec, stats);
      copyInto(yPlus, y);
      addScaledInto(yPlus, oVec, w, stats);
      const own = cosineSim(yPlus, oVec, stats);
      const score = own - loadPenalty * shard.factCount;

      if (score > bestScoreA) {
        bestScoreB = bestScoreA;
        bestShardB = bestShardA;
        bestScoreA = score;
        bestShardA = shardId;
      } else if (score > bestScoreB && shardId !== bestShardA) {
        bestScoreB = score;
        bestShardB = shardId;
      }
    }

    if (kb.shardCount > 1 && bestShardB === bestShardA) bestShardB = (bestShardA + 1) % kb.shardCount;

    assignment.set(fact.fact_id, [bestShardA, bestShardB]);
    kb.addFactToShard(fact, bestShardA, stats);
    if (bestShardB !== bestShardA) kb.addFactToShard(fact, bestShardB, stats);

    if (onProgress && (idx + 1) % progressEvery === 0) onProgress({ phase: "build", done: idx + 1, total: facts.length });
    if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
  }

  return { assignment };
}

