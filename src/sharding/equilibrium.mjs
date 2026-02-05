import { addScaledInto, copyInto, cosineSim, createComplexVector } from "../vsa/complex.mjs";
import { makeDeterministicRng, shuffleInPlace } from "./common.mjs";
import { yieldToEventLoop } from "../util/async.mjs";

/**
 * Maintains probe sets for each shard to evaluate shard health.
 * Probes are a sample of facts from each shard used to estimate
 * retrieval quality without evaluating all facts.
 */
class ProbeManager {
  constructor(shardCount, probeCount, rng) {
    this.shardCount = shardCount;
    this.probeCount = probeCount;
    this.rng = rng;
    // factsByShardId[shardId] = [fact, fact, ...]
    this.factsByShardId = Array.from({ length: shardCount }, () => []);
    // probesByShardId[shardId] = [fact, fact, ...] (subset for health eval)
    this.probesByShardId = Array.from({ length: shardCount }, () => []);
  }

  addFact(fact, shardId) {
    this.factsByShardId[shardId].push(fact);
  }

  removeFact(factId, shardId) {
    const facts = this.factsByShardId[shardId];
    const idx = facts.findIndex((f) => f.fact_id === factId);
    if (idx >= 0) {
      facts.splice(idx, 1);
    }
    // Also remove from probes if present
    const probes = this.probesByShardId[shardId];
    const probeIdx = probes.findIndex((f) => f.fact_id === factId);
    if (probeIdx >= 0) {
      probes.splice(probeIdx, 1);
    }
  }

  moveFact(fact, fromShardId, toShardId) {
    this.removeFact(fact.fact_id, fromShardId);
    this.addFact(fact, toShardId);
  }

  /**
   * Refresh probe sets for all shards by sampling from current facts.
   * Called at the start of each pass.
   */
  refreshProbes() {
    for (let k = 0; k < this.shardCount; k++) {
      const facts = this.factsByShardId[k];
      if (facts.length <= this.probeCount) {
        this.probesByShardId[k] = facts.slice();
      } else {
        // Fisher-Yates partial shuffle to select probeCount items
        const shuffled = facts.slice();
        for (let i = 0; i < this.probeCount; i++) {
          const j = i + Math.floor(this.rng() * (shuffled.length - i));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        this.probesByShardId[k] = shuffled.slice(0, this.probeCount);
      }
    }
  }

  getProbes(shardId) {
    return this.probesByShardId[shardId];
  }
}

/**
 * Evaluates health of a shard based on probe facts.
 * Health = mean retrievability score across probe facts.
 * Returns 1.0 for empty shards (no probes = no degradation signal).
 */
function evaluateShardHealth(kb, shardId, probes, stats) {
  if (probes.length === 0) return 1.0;

  const y = createComplexVector(kb.D);
  let totalScore = 0;

  for (const probe of probes) {
    const sVec = kb.getEntityVec(probe.s);
    const rVec = kb.getRelationVec(probe.r);
    const oVec = kb.getEntityVec(probe.o);
    kb.shards[shardId].factMemory.retrieve(y, sVec, rVec, stats);
    totalScore += cosineSim(y, oVec, stats);
  }

  return totalScore / probes.length;
}

export async function buildEquilibriumRouting({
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
  onProgress = null,
  progressEvery = 1000,
  yieldEvery = 500
}) {
  const assignment = new Map();
  const rng = makeDeterministicRng(seed, "equilibrium-shuffle");
  const probeRng = makeDeterministicRng(seed, "probe-selection");

  // Initialize probe manager
  const probeManager = new ProbeManager(kb.shardCount, probeCount, probeRng);

  if (init === "subject_hash") {
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      const shardId = kb.constructor.subjectHashShardId
        ? kb.constructor.subjectHashShardId(fact.s, kb.shardCount)
        : (Math.abs(hashString(fact.s)) % kb.shardCount);
      assignment.set(fact.fact_id, shardId);
      kb.addFactToShard(fact, shardId, stats);
      probeManager.addFact(fact, shardId);
      if (onProgress && (idx + 1) % progressEvery === 0) {
        onProgress({ phase: "init", done: idx + 1, total: facts.length });
      }
      if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
    }
  } else if (init === "all_zero") {
    for (let idx = 0; idx < facts.length; idx++) {
      const fact = facts[idx];
      assignment.set(fact.fact_id, 0);
      kb.addFactToShard(fact, 0, stats);
      probeManager.addFact(fact, 0);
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

    // Refresh probe sets at the start of each pass
    probeManager.refreshProbes();

    // Pre-compute shard health for this pass
    const shardHealth = new Float64Array(kb.shardCount);
    for (let k = 0; k < kb.shardCount; k++) {
      shardHealth[k] = evaluateShardHealth(kb, k, probeManager.getProbes(k), stats);
    }

    if (onProgress) onProgress({ phase: "pass_start", pass: passes + 1, maxPasses });

    for (let idx = 0; idx < order.length; idx++) {
      const fact = order[idx];
      const currentShard = assignment.get(fact.fact_id);
      const sVec = kb.getEntityVec(fact.s);
      const rVec = kb.getRelationVec(fact.r);
      const oVec = kb.getEntityVec(fact.o);
      const w = fact.weight ?? 1;

      const candidates = new Set();
      candidates.add(currentShard);
      const topC = candidateShardCount ?? kb.shardCount;
      for (const shardId of kb.routeShards(fact.s, fact.r, Math.min(topC, kb.shardCount), stats)) {
        candidates.add(shardId);
      }

      // Score function that evaluates retrievability in a shard
      // When evaluating a move FROM currentShard TO candidateShard, we compare:
      // - Score if fact STAYS in current shard (signal is there, counted in factCount)
      // - Score if fact MOVES to candidate shard (signal added to candidate, factCount+1 there)
      // Note: We don't subtract from currentShard's factCount when comparing because
      // we're evaluating "where is this fact best placed", not "what happens to other facts"
      const scoreInShard = (shardId, isCurrentShard) => {
        const shard = kb.shards[shardId];
        shard.factMemory.retrieve(y, sVec, rVec, stats);

        let retrievabilityScore;
        let effectiveFactCount;

        if (isCurrentShard) {
          // Fact is already in this shard - retrieve already includes its contribution
          retrievabilityScore = cosineSim(y, oVec, stats);
          effectiveFactCount = shard.factCount;
        } else {
          // Fact is NOT in this shard - simulate adding it
          copyInto(yPlus, y);
          addScaledInto(yPlus, oVec, w, stats);
          retrievabilityScore = cosineSim(yPlus, oVec, stats);
          effectiveFactCount = shard.factCount + 1;
        }

        // Combine: retrievability - load penalty - health penalty
        // Health penalty: penalize moving to unhealthy shards
        const health = shardHealth[shardId];
        return retrievabilityScore
          - loadPenalty * effectiveFactCount
          - healthPenalty * (1 - health);
      };

      // SYMMETRIC SCORING: Both evaluate "what if fact is in this shard"
      const currentScore = scoreInShard(currentShard, true);
      let bestShard = currentShard;
      let bestScore = currentScore;

      for (const shardId of candidates) {
        if (shardId === currentShard) continue;
        const score = scoreInShard(shardId, false); // not current shard
        if (score > bestScore) {
          bestScore = score;
          bestShard = shardId;
        }
      }

      if (bestShard !== currentShard && bestScore - currentScore > epsilon) {
        kb.removeFactFromShard(fact, currentShard, stats);
        kb.addFactToShard(fact, bestShard, stats);
        probeManager.moveFact(fact, currentShard, bestShard);
        assignment.set(fact.fact_id, bestShard);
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
