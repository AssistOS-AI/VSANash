import { addScaledInto, copyInto, cosineSim, createComplexVector } from "../vsa/complex.mjs";
import { makeDeterministicRng, shuffleInPlace } from "./common.mjs";
import { yieldToEventLoop } from "../util/async.mjs";

/**
 * Multi-write assignment: each fact can be placed in up to 2 shards
 * with weights that sum to 1.
 *
 * @typedef {Object} MultiWritePlacement
 * @property {number[]} shards - Array of 1-2 shard IDs
 * @property {number[]} weights - Array of corresponding weights (sum = 1)
 */

/**
 * Builds multi-write equilibrium routing where each fact can be written
 * to up to 2 shards with weight splitting.
 */
export async function buildMultiWriteEquilibriumRouting({
  kb,
  facts,
  stats,
  seed = 0,
  init = "subject_hash",
  maxPasses = 10,
  epsilon = 1e-4,
  loadPenalty = 0.0,
  healthPenalty = 0.0,
  probeCount = 15,
  candidateShardCount = null,
  enableDualWrite = true,
  dualWriteThreshold = 0.1, // min improvement to enable second shard
  onProgress = null,
  progressEvery = 1000,
  yieldEvery = 500
}) {
  // assignment: Map<fact_id, MultiWritePlacement>
  const assignment = new Map();
  const rng = makeDeterministicRng(seed, "multiwrite-shuffle");

  // Initialize with single-write placement
  if (init === "subject_hash") {
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      const shardId = kb.constructor.subjectHashShardId
        ? kb.constructor.subjectHashShardId(fact.s, kb.shardCount)
        : (Math.abs(hashString(fact.s)) % kb.shardCount);
      assignment.set(fact.fact_id, { shards: [shardId], weights: [1.0] });
      kb.addFactToShardWeighted(fact, shardId, 1.0, stats);
      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "init", done: idx + 1, total: facts.length });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }
  } else if (init === "all_zero") {
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      assignment.set(fact.fact_id, { shards: [0], weights: [1.0] });
      kb.addFactToShardWeighted(fact, 0, 1.0, stats);
      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "init", done: idx + 1, total: facts.length });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }
  } else {
    throw new Error(`Unknown init: ${init}`);
  }

  const order = facts.slice();
  const y = createComplexVector(kb.D);
  const yPlus = createComplexVector(kb.D);

  let totalMoves = 0;
  let passes = 0;

  for (passes = 0; passes < maxPasses; passes++) {
    shuffleInPlace(order, rng);
    let moves = 0;

    if (onProgress) onProgress({ phase: "pass_start", pass: passes + 1, maxPasses });

    for (let idx = 0; idx < order.length; idx++) {
      const fact = order[idx];
      const currentPlacement = assignment.get(fact.fact_id);
      const sVec = kb.getEntityVec(fact.s);
      const rVec = kb.getRelationVec(fact.r);
      const oVec = kb.getEntityVec(fact.o);
      const w = fact.weight ?? 1;

      // Gather candidate shards
      const candidates = new Set(currentPlacement.shards);
      const topC = candidateShardCount ?? kb.shardCount;
      for (const shardId of kb.routeShards(fact.s, fact.r, Math.min(topC, kb.shardCount), stats)) {
        candidates.add(shardId);
      }

      // Score each candidate shard
      const shardScores = [];
      for (const shardId of candidates) {
        const shard = kb.shards[shardId];
        shard.factMemory.retrieve(y, sVec, rVec, stats);

        // Check if fact is currently in this shard
        const isInShard = currentPlacement.shards.includes(shardId);

        let score;
        if (isInShard) {
          score = cosineSim(y, oVec, stats) - loadPenalty * shard.factCount;
        } else {
          copyInto(yPlus, y);
          addScaledInto(yPlus, oVec, w, stats);
          score = cosineSim(yPlus, oVec, stats) - loadPenalty * (shard.factCount + 1);
        }
        shardScores.push({ shardId, score });
      }

      // Sort by score descending
      shardScores.sort((a, b) => b.score - a.score);

      // Determine best placement
      let newPlacement;
      if (enableDualWrite && shardScores.length >= 2) {
        const best = shardScores[0];
        const second = shardScores[1];

        // Enable dual-write if second shard provides meaningful benefit
        if (second.score > 0 && best.score - second.score < dualWriteThreshold) {
          // Weight proportional to scores (normalized)
          const totalScore = best.score + second.score;
          const w1 = best.score / totalScore;
          const w2 = second.score / totalScore;
          newPlacement = {
            shards: [best.shardId, second.shardId],
            weights: [w1, w2]
          };
        } else {
          newPlacement = { shards: [best.shardId], weights: [1.0] };
        }
      } else {
        newPlacement = { shards: [shardScores[0].shardId], weights: [1.0] };
      }

      // Check if placement changed
      const placementChanged =
        newPlacement.shards.length !== currentPlacement.shards.length ||
        !newPlacement.shards.every((s, i) => s === currentPlacement.shards[i]) ||
        !newPlacement.weights.every((w, i) => Math.abs(w - currentPlacement.weights[i]) < 0.01);

      if (placementChanged) {
        // Remove from old shards
        for (let i = 0; i < currentPlacement.shards.length; i++) {
          kb.removeFactFromShardWeighted(
            fact,
            currentPlacement.shards[i],
            currentPlacement.weights[i],
            stats
          );
        }
        // Add to new shards
        for (let i = 0; i < newPlacement.shards.length; i++) {
          kb.addFactToShardWeighted(fact, newPlacement.shards[i], newPlacement.weights[i], stats);
        }
        assignment.set(fact.fact_id, newPlacement);
        moves += 1;
      }

      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "pass_progress", pass: passes + 1, done: idx + 1, total: order.length, moves });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }

    totalMoves += moves;
    if (onProgress) onProgress({ phase: "pass_end", pass: passes + 1, moves });
    if (moves === 0) break;
  }

  return { assignment, passes: passes + 1, moves: totalMoves };
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}
