import { addScaledInto, copyInto, cosineSim, createComplexVector } from "../vsa/complex.mjs";
import { makeDeterministicRng, shuffleInPlace } from "./common.mjs";
import { yieldToEventLoop } from "../util/async.mjs";

function hashString(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function subjectHashShardId(kb, subjectId, K) {
  if (typeof kb.constructor.subjectHashShardId === "function") return kb.constructor.subjectHashShardId(subjectId, K);
  return hashString(subjectId) % K;
}

export async function buildEquilibriumRouting2W({
  kb,
  facts,
  stats,
  seed = 0,
  init = "subject_hash_2w",
  salt = "mw2",
  maxPasses = 10,
  epsilon = 1e-4,
  loadPenalty = 0.0,
  candidateShardCount = null,
  onProgress = null,
  progressEvery = 1000,
  yieldEvery = 500
}) {
  const assignment = new Map();
  const K = kb.shardCount;

  if (init === "subject_hash_2w") {
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      const shardA = subjectHashShardId(kb, fact.s, K);
      let shardB = subjectHashShardId(kb, `${salt}\0${fact.s}`, K);
      if (K > 1 && shardB === shardA) shardB = (shardA + 1) % K;
      assignment.set(fact.fact_id, [shardA, shardB]);
      kb.addFactToShard(fact, shardA, stats);
      if (shardB !== shardA) kb.addFactToShard(fact, shardB, stats);
      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "init", done: idx + 1, total: facts.length });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }
  } else if (init === "all_zero") {
    const shardA = 0;
    const shardB = K > 1 ? 1 : 0;
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      assignment.set(fact.fact_id, [shardA, shardB]);
      kb.addFactToShard(fact, shardA, stats);
      if (shardB !== shardA) kb.addFactToShard(fact, shardB, stats);
      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "init", done: idx + 1, total: facts.length });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }
  } else {
    throw new Error(`Unknown init: ${init}`);
  }

  const rng = makeDeterministicRng(seed, "equilibrium2w-shuffle");
  const order = facts.slice();
  const y = createComplexVector(kb.D);
  const yPlus = createComplexVector(kb.D);

  const topC = candidateShardCount ?? K;

  const scoreInShard = (shardId, sVec, rVec, oVec, w, addSignal) => {
    const shard = kb.shards[shardId];
    shard.factMemory.retrieve(y, sVec, rVec, stats);
    if (addSignal) {
      copyInto(yPlus, y);
      addScaledInto(yPlus, oVec, w, stats);
      return cosineSim(yPlus, oVec, stats) - loadPenalty * shard.factCount;
    }
    return cosineSim(y, oVec, stats) - loadPenalty * shard.factCount;
  };

  let totalMoves = 0;
  let passesExecuted = 0;

  for (let pass = 0; pass < maxPasses; pass++) {
    passesExecuted += 1;
    shuffleInPlace(order, rng);
    let moves = 0;

    if (onProgress) onProgress({ phase: "pass_start", pass: pass + 1, maxPasses });

    for (let idx = 0; idx < order.length; idx++) {
      const fact = order[idx];
      const current = assignment.get(fact.fact_id);
      if (!current) continue;

      let shardA = current[0];
      let shardB = current[1];
      if (shardA === shardB && K > 1) shardB = (shardA + 1) % K;

      const sVec = kb.getEntityVec(fact.s);
      const rVec = kb.getRelationVec(fact.r);
      const oVec = kb.getEntityVec(fact.o);
      const w = fact.weight ?? 1;

      const candidates = new Set([shardA, shardB]);
      for (const shardId of kb.routeShards(fact.s, fact.r, Math.min(topC, K), stats)) candidates.add(shardId);

      const tryMove = (slot) => {
        const from = slot === 0 ? shardA : shardB;
        const other = slot === 0 ? shardB : shardA;
        const fromScore = scoreInShard(from, sVec, rVec, oVec, w, false);
        const otherScore = scoreInShard(other, sVec, rVec, oVec, w, false);
        const base = fromScore + otherScore;

        let bestShard = from;
        let bestScore = base;

        for (const shardId of candidates) {
          if (shardId === from) continue;
          if (shardId === other) continue;
          const score = scoreInShard(shardId, sVec, rVec, oVec, w, true) + otherScore;
          if (score > bestScore) {
            bestScore = score;
            bestShard = shardId;
          }
        }

        if (bestShard !== from && bestScore - base > epsilon) {
          kb.removeFactFromShard(fact, from, stats);
          kb.addFactToShard(fact, bestShard, stats);
          if (slot === 0) shardA = bestShard;
          else shardB = bestShard;
          assignment.set(fact.fact_id, [shardA, shardB]);
          moves += 1;
        }
      };

      tryMove(0);
      tryMove(1);

      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "pass_progress", pass: pass + 1, done: idx + 1, total: order.length, moves });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }

    totalMoves += moves;
    if (onProgress) onProgress({ phase: "pass_end", pass: pass + 1, moves });
    if (moves === 0) break;
  }

  return { assignment, passes: passesExecuted, moves: totalMoves };
}
