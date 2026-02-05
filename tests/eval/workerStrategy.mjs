import { parentPort, workerData } from "node:worker_threads";
import { performance } from "node:perf_hooks";

import { generateScenarioDataset } from "../../src/eval/generators.mjs";
import { SymbolSpace } from "../../src/kb/SymbolSpace.mjs";
import { ShardedKB } from "../../src/kb/ShardedKB.mjs";
import { corruptFreqDrop, corruptTimeMask } from "../../src/kb/corruption.mjs";
import { BipolarSpace } from "../../src/hdc/BipolarSpace.mjs";
import { BipolarShardedKB } from "../../src/hdc/BipolarShardedKB.mjs";
import { XorMajorityShardedKB } from "../../src/hdc/XorMajorityShardedKB.mjs";
import { OpStats } from "../../src/vsa/stats.mjs";
import { createComplexVector, addScaledInto, cosineSim } from "../../src/vsa/complex.mjs";
import { makeDeterministicRng } from "../../src/util/random.mjs";

import { buildNoSharding } from "../../src/sharding/noSharding.mjs";
import { buildSubjectHash } from "../../src/sharding/subjectHash.mjs";
import { buildSubjectHash2W } from "../../src/sharding/subjectHash2W.mjs";
import { buildRelationHash } from "../../src/sharding/relationHash.mjs";
import { buildKeyHash, buildKeyHash2W } from "../../src/sharding/keyHash.mjs";
import { buildKeyPack } from "../../src/sharding/keyPack.mjs";
import { buildCollisionGreedy } from "../../src/sharding/collisionGreedy.mjs";
import { buildCollisionGreedy2W } from "../../src/sharding/collisionGreedy2W.mjs";
import { buildEquilibriumRouting } from "../../src/sharding/equilibrium.mjs";
import { buildEquilibriumRouting2W } from "../../src/sharding/equilibrium2W.mjs";

import { aggregateMetrics, evaluateRanking } from "./metrics.mjs";

const { scenario, backendId = "hrr", strategyId, systemId: systemIdFromMain, config } = workerData;
const systemId = systemIdFromMain ?? `${backendId}/${strategyId}`;

function post(message) {
  parentPort.postMessage({ scenarioId: scenario.id, backendId, strategyId, systemId, ...message });
}

function serializeError(err) {
  if (!err) return { message: "Unknown error" };
  if (err instanceof Error) return { message: err.message, stack: err.stack, name: err.name };
  return { message: String(err) };
}

function shardCountFor(strategy, scenarioObj) {
  if (strategy === "single_memory") return 1;
  return scenarioObj.params.K;
}

function estimateTypedArrayBytes({ backend, D, shardCount, entityCount, relationCount }) {
  if (backend === "hrr") {
    const symbolBytes = (entityCount + relationCount) * D * 16;
    const shardBytes = shardCount * D * 32;
    return symbolBytes + shardBytes;
  }
  if (backend === "hdc") {
    const symbolBytes = (entityCount + relationCount) * D;
    const shardBytes = shardCount * D * 8;
    return symbolBytes + shardBytes;
  }
  if (backend === "xor_majority") {
    const symbolBytes = (entityCount + relationCount) * D;
    const shardBytes = shardCount * D * 2;
    return symbolBytes + shardBytes;
  }
  return 0;
}

function maybeSampleQueries(queries, maxQueries, rng) {
  if (queries.length <= maxQueries) return queries;
  const sampled = [];
  for (let i = 0; i < maxQueries; i++) sampled.push(queries[Math.floor(rng() * queries.length)]);
  return sampled;
}

function buildQueriesFromFacts(facts) {
  const keyToAnswers = new Map();
  for (const f of facts) {
    const key = `${f.s}\0${f.r}`;
    let set = keyToAnswers.get(key);
    if (!set) {
      set = new Set();
      keyToAnswers.set(key, set);
    }
    set.add(f.o);
  }
  let q = 0;
  return [...keyToAnswers.entries()].map(([key, answersSet]) => {
    const [s, r] = key.split("\0");
    return { q_id: `q${String(q++).padStart(7, "0")}`, s, r, answers: [...answersSet] };
  });
}

function buildSrShardIndex({ facts, assignment }) {
  const map = new Map();
  for (const f of facts) {
    const key = `${f.s}\0${f.r}`;
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    const shardIdOrIds = assignment.get(f.fact_id);
    if (Array.isArray(shardIdOrIds)) {
      for (const shardId of shardIdOrIds) set.add(shardId);
    } else if (shardIdOrIds !== undefined && shardIdOrIds !== null) {
      set.add(shardIdOrIds);
    }
  }
  return map;
}

function shardHitRate({ kb, queries, srShardIndex, topM, stats }) {
  let hit = 0;
  for (const q of queries) {
    const routed = kb.routeShards(q.s, q.r, topM, stats);
    const correct = srShardIndex.get(`${q.s}\0${q.r}`);
    let ok = false;
    if (correct) {
      for (const shardId of routed) {
        if (correct.has(shardId)) {
          ok = true;
          break;
        }
      }
    }
    if (ok) hit += 1;
  }
  return queries.length === 0 ? 0 : hit / queries.length;
}

function cloneKb(kb) {
  const clone = Object.create(Object.getPrototypeOf(kb));
  Object.assign(clone, kb);
  clone.shards = kb.shards.map((s) => {
    const shard = Object.create(Object.getPrototypeOf(s));
    Object.assign(shard, s);
    shard.factMemory = Object.create(Object.getPrototypeOf(s.factMemory));
    Object.assign(shard.factMemory, s.factMemory);
    shard.factMemory.vec = { re: s.factMemory.vec.re.slice(), im: s.factMemory.vec.im.slice() };
    shard.routerMemory = Object.create(Object.getPrototypeOf(s.routerMemory));
    Object.assign(shard.routerMemory, s.routerMemory);
    shard.routerMemory.vec = { re: s.routerMemory.vec.re.slice(), im: s.routerMemory.vec.im.slice() };
    return shard;
  });
  return clone;
}

function applyCorruption(kb, corruption, rate, seedLabel, stats) {
  const rng = makeDeterministicRng(seedLabel, "corr");
  for (const shard of kb.shards) {
    if (corruption.type === "freq_drop") {
      shard.factMemory.vec = corruptFreqDrop(shard.factMemory.vec, rate, rng);
      shard.routerMemory.vec = corruptFreqDrop(shard.routerMemory.vec, rate, rng);
    } else if (corruption.type === "time_mask") {
      shard.factMemory.vec = corruptTimeMask(shard.factMemory.vec, rate, rng, stats);
      shard.routerMemory.vec = corruptTimeMask(shard.routerMemory.vec, rate, rng, stats);
    } else {
      throw new Error(`Unknown corruption type: ${corruption.type}`);
    }
  }
}

async function evaluateScenario({ kb, evalType, queries, topM, topK, srIndex, stageLabel }) {
  const stats = new OpStats();
  const perQuery = [];

  const bestWrongScoreFromRanking = (ranking, answersSet) => {
    for (const c of ranking) {
      if (!answersSet.has(c.id)) return c.score;
    }
    return Number.NaN;
  };

  const bestAnswerScoreFromVector = (queryVec, answerIds, qNorm, entityNorm, scoreFn) => {
    let best = -Infinity;
    for (const ansId of answerIds) best = Math.max(best, scoreFn(queryVec, ansId, qNorm, entityNorm));
    return best;
  };

  const scoreAnswerCosineTyped = (queryVec, ansId, qNorm, entityNorm) => {
    const v = kb.getEntityVec(ansId);
    let dot = 0;
    for (let i = 0; i < queryVec.length; i++) dot += queryVec[i] * v[i];
    const denom = qNorm * entityNorm;
    return denom === 0 ? 0 : dot / denom;
  };

  if (evalType === "single_hop") {
    const yScratch = backendId === "hrr" ? createComplexVector(kb.D) : null;
    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      const ranking = kb.answerSingleHop({ sId: q.s, rId: q.r, topM, topK, stats });
      const base = evaluateRanking({ predictedIds: ranking.map((x) => x.id), answerIds: q.answers, k: topK });

      const answersSet = new Set(q.answers);
      const bestWrong = bestWrongScoreFromRanking(ranking, answersSet);

      let bestAnswer = -Infinity;
      if (backendId === "hrr") {
        const sVec = kb.getEntityVec(q.s);
        const rVec = kb.getRelationVec(q.r);
        const shardIds = kb.routeShards(q.s, q.r, topM, stats);
        for (const shardId of shardIds) {
          const shard = kb.shards[shardId];
          shard.factMemory.retrieve(yScratch, sVec, rVec, stats);
          for (const ansId of q.answers) bestAnswer = Math.max(bestAnswer, cosineSim(yScratch, kb.getEntityVec(ansId), stats));
        }
      } else {
        const y = kb.retrieveSingleHopVector({ sId: q.s, rId: q.r, topM, stats });
        let qNorm2 = 0;
        for (let d = 0; d < y.length; d++) qNorm2 += y[d] * y[d];
        const qNorm = Math.sqrt(qNorm2);
        bestAnswer = bestAnswerScoreFromVector(y, q.answers, qNorm, kb.entityNorm, scoreAnswerCosineTyped);
      }

      const margin = Number.isFinite(bestWrong) && Number.isFinite(bestAnswer) ? bestAnswer - bestWrong : Number.NaN;
      perQuery.push({ ...base, margin });
      if ((i + 1) % 100 === 0) post({ type: "progress", kind: "eval", stage: stageLabel, done: i + 1, total: queries.length });
    }
  } else if (evalType === "two_hop") {
    const yScratch = backendId === "hrr" ? createComplexVector(kb.D) : null;
    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      const first = kb.answerSingleHop({ sId: q.s, rId: q.r1, topM, topK: 1, stats });
      const mid = first[0]?.id ?? null;
      const ranking = mid ? kb.answerSingleHop({ sId: mid, rId: q.r2, topM, topK, stats }) : [];
      const base = evaluateRanking({ predictedIds: ranking.map((x) => x.id), answerIds: q.answers, k: topK });

      const answersSet = new Set(q.answers);
      const bestWrong = bestWrongScoreFromRanking(ranking, answersSet);

      let bestAnswer = -Infinity;
      if (mid) {
        if (backendId === "hrr") {
          const sVec = kb.getEntityVec(mid);
          const rVec = kb.getRelationVec(q.r2);
          const shardIds = kb.routeShards(mid, q.r2, topM, stats);
          for (const shardId of shardIds) {
            const shard = kb.shards[shardId];
            shard.factMemory.retrieve(yScratch, sVec, rVec, stats);
            for (const ansId of q.answers) bestAnswer = Math.max(bestAnswer, cosineSim(yScratch, kb.getEntityVec(ansId), stats));
          }
        } else {
          const y = kb.retrieveSingleHopVector({ sId: mid, rId: q.r2, topM, stats });
          let qNorm2 = 0;
          for (let d = 0; d < y.length; d++) qNorm2 += y[d] * y[d];
          const qNorm = Math.sqrt(qNorm2);
          bestAnswer = bestAnswerScoreFromVector(y, q.answers, qNorm, kb.entityNorm, scoreAnswerCosineTyped);
        }
      }

      const margin = Number.isFinite(bestWrong) && Number.isFinite(bestAnswer) ? bestAnswer - bestWrong : Number.NaN;
      perQuery.push({ ...base, margin });
      if ((i + 1) % 100 === 0) post({ type: "progress", kind: "eval", stage: stageLabel, done: i + 1, total: queries.length });
    }
  } else if (evalType === "intersection") {
    if (backendId === "hrr") {
      const y = createComplexVector(kb.D);
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const y1 = kb.retrieveSingleHopVector({ sId: q.s, rId: q.r1, topM, stats });
        const y2 = kb.retrieveSingleHopVector({ sId: q.s, rId: q.r2, topM, stats });
        y.re.fill(0);
        y.im.fill(0);
        addScaledInto(y, y1, 1, stats);
        addScaledInto(y, y2, 1, stats);
        const ranking = kb.answerFromVector({ queryVec: y, topK, stats });
        const base = evaluateRanking({ predictedIds: ranking.map((x) => x.id), answerIds: q.answers, k: topK });
        const answersSet = new Set(q.answers);
        const bestWrong = bestWrongScoreFromRanking(ranking, answersSet);
        const bestAnswer = bestAnswerScoreFromVector(y, q.answers, null, null, (vec, ansId) => cosineSim(vec, kb.getEntityVec(ansId), stats));
        const margin = Number.isFinite(bestWrong) && Number.isFinite(bestAnswer) ? bestAnswer - bestWrong : Number.NaN;
        perQuery.push({ ...base, margin });
        if ((i + 1) % 100 === 0) post({ type: "progress", kind: "eval", stage: stageLabel, done: i + 1, total: queries.length });
      }
    } else {
      const y = new Float64Array(kb.D);
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const y1 = kb.retrieveSingleHopVector({ sId: q.s, rId: q.r1, topM, stats });
        const y2 = kb.retrieveSingleHopVector({ sId: q.s, rId: q.r2, topM, stats });
        for (let d = 0; d < y.length; d++) y[d] = y1[d] + y2[d];
        const ranking = kb.answerFromVector({ queryVec: y, topK, stats });
        const base = evaluateRanking({ predictedIds: ranking.map((x) => x.id), answerIds: q.answers, k: topK });
        const answersSet = new Set(q.answers);
        const bestWrong = bestWrongScoreFromRanking(ranking, answersSet);
        let qNorm2 = 0;
        for (let d = 0; d < y.length; d++) qNorm2 += y[d] * y[d];
        const qNorm = Math.sqrt(qNorm2);
        const bestAnswer = bestAnswerScoreFromVector(y, q.answers, qNorm, kb.entityNorm, scoreAnswerCosineTyped);
        const margin = Number.isFinite(bestWrong) && Number.isFinite(bestAnswer) ? bestAnswer - bestWrong : Number.NaN;
        perQuery.push({ ...base, margin });
        if ((i + 1) % 100 === 0) post({ type: "progress", kind: "eval", stage: stageLabel, done: i + 1, total: queries.length });
      }
    }
  } else {
    throw new Error(`Unknown eval type: ${evalType}`);
  }

  const metrics = aggregateMetrics(perQuery);
  const routeHitRate = evalType === "single_hop" ? shardHitRate({ kb, queries, srShardIndex: srIndex, topM, stats }) : 0;
  return { metrics, routeHitRate, ops: stats.clone() };
}

function shardLoadStats(kb) {
  const loads = kb.shards.map((s) => s.factCount);
  const min = Math.min(...loads);
  const max = Math.max(...loads);
  const mean = loads.reduce((a, b) => a + b, 0) / Math.max(1, loads.length);
  return { min, max, mean };
}

async function buildStrategy({ kb, facts, buildStats }) {
  const progressEvery = config.fast ? 1500 : 1000;
  const yieldEvery = 0;
  const onProgress = (p) => post({ type: "progress", kind: "build", progress: p });

  const loadPenalty = Number.isFinite(config.loadPenalty) ? config.loadPenalty : 1e-4;
  const epsilon = Number.isFinite(config.epsilon) ? config.epsilon : 1e-4;
  const maxPasses = Number.isFinite(config.maxPasses) ? Math.max(1, Math.floor(config.maxPasses)) : (config.fast ? 3 : 6);
  const healthPenalty = Number.isFinite(config.healthPenalty) ? config.healthPenalty : 0.0;
  const probeCount = Number.isFinite(config.probeCount) ? Math.max(0, Math.floor(config.probeCount)) : 15;
  const candidateShardCount = Number.isFinite(config.candidateShardCount)
    ? Math.max(1, Math.floor(config.candidateShardCount))
    : (config.fast ? 4 : 6);

  if (strategyId === "single_memory") {
    return buildNoSharding({ kb, facts, stats: buildStats, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "subject_hash") {
    return buildSubjectHash({ kb, facts, stats: buildStats, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "relation_hash") {
    return buildRelationHash({ kb, facts, stats: buildStats, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "key_hash") {
    return buildKeyHash({ kb, facts, stats: buildStats, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "key_pack") {
    return buildKeyPack({ kb, facts, stats: buildStats, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "subject_hash_2w") {
    return buildSubjectHash2W({ kb, facts, stats: buildStats, salt: `${config.globalSeed}:${scenario.id}:2w`, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "key_hash_2w") {
    return buildKeyHash2W({ kb, facts, stats: buildStats, salt: `${config.globalSeed}:${scenario.id}:2w`, onProgress, progressEvery, yieldEvery });
  }
  if (backendId !== "hrr") {
    throw new Error(`Strategy ${strategyId} is not implemented for backend=${backendId}`);
  }
  if (strategyId === "collision_greedy") {
    return buildCollisionGreedy({ kb, facts, stats: buildStats, loadPenalty, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "collision_greedy_2w") {
    return buildCollisionGreedy2W({ kb, facts, stats: buildStats, loadPenalty, onProgress, progressEvery, yieldEvery });
  }
  if (strategyId === "equilibrium") {
    return buildEquilibriumRouting({
      kb,
      facts,
      stats: buildStats,
      seed: `${config.globalSeed}:${scenario.id}`,
      maxPasses,
      epsilon,
      loadPenalty,
      healthPenalty,
      probeCount,
      candidateShardCount,
      onProgress,
      progressEvery,
      yieldEvery
    });
  }
  if (strategyId === "equilibrium_2w") {
    return buildEquilibriumRouting2W({
      kb,
      facts,
      stats: buildStats,
      seed: `${config.globalSeed}:${scenario.id}:2w`,
      init: "subject_hash_2w",
      salt: `${config.globalSeed}:${scenario.id}:2w`,
      maxPasses,
      epsilon,
      loadPenalty,
      candidateShardCount,
      onProgress,
      progressEvery,
      yieldEvery
    });
  }
  throw new Error(`Unknown strategy: ${strategyId}`);
}

async function runNonStreaming({ dataset, entitySpace, relationSpace, queries, topM, topK }) {
  const D = entitySpace.D;
  const K = shardCountFor(strategyId, scenario);
  let kb;
  if (backendId === "hrr") kb = new ShardedKB({ D, shardCount: K, entitySpace, relationSpace });
  else if (backendId === "hdc") kb = new BipolarShardedKB({ D, shardCount: K, entitySpace, relationSpace });
  else if (backendId === "xor_majority") kb = new XorMajorityShardedKB({ D, shardCount: K, entitySpace, relationSpace });
  else throw new Error(`Unknown backend: ${backendId}`);

  post({ type: "phase", phase: "build", detail: `shards=${K} facts=${dataset.facts.length}` });
  const buildStart = performance.now();
  const buildStats = new OpStats();
  const buildOut = await buildStrategy({ kb, facts: dataset.facts, buildStats });
  const buildMs = performance.now() - buildStart;

  const srIndex = buildSrShardIndex({ facts: dataset.facts, assignment: buildOut.assignment });
  const load = shardLoadStats(kb);
  const memBytes = estimateTypedArrayBytes({
    backend: backendId,
    D,
    shardCount: K,
    entityCount: entitySpace.size,
    relationCount: relationSpace.size
  });

  const results = [];

  const evalOnce = async ({ label, kbToEval, corruptionTag = null }) => {
    const detail = label === "eval" ? `queries=${queries.length}` : `${label} queries=${queries.length}`;
    post({ type: "phase", phase: "eval", detail });
    const evalStart = performance.now();
    const evalOut = await evaluateScenario({
      kb: kbToEval,
      evalType: scenario.eval,
      queries,
      topM,
      topK,
      srIndex,
      stageLabel: label
    });
    const evalMs = performance.now() - evalStart;
    return { evalOut, evalMs, corruptionTag };
  };

  if (scenario.corruption) {
    if (backendId !== "hrr") {
      const base = await evalOnce({ label: "eval", kbToEval: kb, corruptionTag: null });
      results.push({
        scenario: scenario.id,
        backend: backendId,
        system: systemId,
        strategy: strategyId,
        D,
        memBytes,
        buildMs,
        evalMs: base.evalMs,
        shardCount: K,
        shardLoad: load,
        buildInfo: { ...(buildOut.passes ? { passes: buildOut.passes } : {}), ...(buildOut.moves ? { moves: buildOut.moves } : {}) },
        ...base.evalOut
      });
      return results;
    }
    const base = await evalOnce({ label: "baseline", kbToEval: kb, corruptionTag: "none" });
    results.push({
      scenario: scenario.id,
      backend: backendId,
      system: systemId,
      strategy: strategyId,
      D,
      memBytes,
      corruption: base.corruptionTag,
      buildMs,
      evalMs: base.evalMs,
      shardCount: K,
      shardLoad: load,
      buildInfo: { ...(buildOut.passes ? { passes: buildOut.passes } : {}), ...(buildOut.moves ? { moves: buildOut.moves } : {}) },
      ...base.evalOut
    });

    for (const rate of scenario.corruption.rates) {
      const corrLabel = `${scenario.corruption.type}:${rate}`;
      post({ type: "phase", phase: "corrupt", detail: corrLabel });
      const corruptedKb = cloneKb(kb);
      const corrStats = new OpStats();
      applyCorruption(corruptedKb, scenario.corruption, rate, `${config.globalSeed}:corr:${scenario.id}:${strategyId}:${rate}`, corrStats);
      const out = await evalOnce({ label: corrLabel, kbToEval: corruptedKb, corruptionTag: corrLabel });
      results.push({
        scenario: scenario.id,
        backend: backendId,
        system: systemId,
        strategy: strategyId,
        D,
        memBytes,
        corruption: out.corruptionTag,
        buildMs,
        evalMs: out.evalMs,
        shardCount: K,
        shardLoad: load,
        buildInfo: { ...(buildOut.passes ? { passes: buildOut.passes } : {}), ...(buildOut.moves ? { moves: buildOut.moves } : {}) },
        ...out.evalOut
      });
    }
  } else {
    const base = await evalOnce({ label: "eval", kbToEval: kb, corruptionTag: null });
    results.push({
      scenario: scenario.id,
      backend: backendId,
      system: systemId,
      strategy: strategyId,
      D,
      memBytes,
      buildMs,
      evalMs: base.evalMs,
      shardCount: K,
      shardLoad: load,
      buildInfo: { ...(buildOut.passes ? { passes: buildOut.passes } : {}), ...(buildOut.moves ? { moves: buildOut.moves } : {}) },
      ...base.evalOut
    });
  }

  return results;
}

async function runStreaming({ dataset, entitySpace, relationSpace, topM, topK, scenarioRng }) {
  const D = entitySpace.D;
  const K = shardCountFor(strategyId, scenario);
  const results = [];
  const memBytes = estimateTypedArrayBytes({
    backend: backendId,
    D,
    shardCount: K,
    entityCount: entitySpace.size,
    relationCount: relationSpace.size
  });

  const seenFacts = [];
  const batchCount = dataset.batches.length;

  for (let b = 0; b < batchCount; b++) {
    const batchFacts = dataset.batches[b];
    for (const fact of batchFacts) seenFacts.push(fact);

    post({ type: "phase", phase: "build", detail: `batch=${b + 1}/${batchCount} shards=${K} facts=${seenFacts.length}` });
    let kb;
    if (backendId === "hrr") kb = new ShardedKB({ D, shardCount: K, entitySpace, relationSpace });
    else if (backendId === "hdc") kb = new BipolarShardedKB({ D, shardCount: K, entitySpace, relationSpace });
    else if (backendId === "xor_majority") kb = new XorMajorityShardedKB({ D, shardCount: K, entitySpace, relationSpace });
    else throw new Error(`Unknown backend: ${backendId}`);
    const buildStart = performance.now();
    const buildStats = new OpStats();
    const buildOut = await buildStrategy({ kb, facts: seenFacts, buildStats });
    const buildMs = performance.now() - buildStart;

    const queries = maybeSampleQueries(buildQueriesFromFacts(seenFacts), config.maxQueries, scenarioRng);
    const srIndex = buildSrShardIndex({ facts: seenFacts, assignment: buildOut.assignment });
    const load = shardLoadStats(kb);

    post({ type: "phase", phase: "eval", detail: `batch=${b + 1}/${batchCount} queries=${queries.length}` });
    const evalStart = performance.now();
    const evalOut = await evaluateScenario({
      kb,
      evalType: scenario.eval,
      queries,
      topM,
      topK,
      srIndex,
      stageLabel: `batch${b + 1}/${batchCount}`
    });
    const evalMs = performance.now() - evalStart;

    results.push({
      scenario: scenario.id,
      batch: b + 1,
      backend: backendId,
      system: systemId,
      strategy: strategyId,
      D,
      memBytes,
      buildMs,
      evalMs,
      shardCount: K,
      shardLoad: load,
      buildInfo: { ...(buildOut.passes ? { passes: buildOut.passes } : {}), ...(buildOut.moves ? { moves: buildOut.moves } : {}) },
      ...evalOut
    });
  }

  return results;
}

async function main() {
  const globalSeed = config.globalSeed;
  const topM = config.topM;
  const topK = config.topK;

  post({ type: "phase", phase: "dataset" });
  const datasetSeed = `${globalSeed}:data:${scenario.id}`;
  const dataset = generateScenarioDataset({ scenario, seed: datasetSeed });

  const symbolSeed = `${globalSeed}:sym:${scenario.id}:${backendId}`;
  post({ type: "phase", phase: "symbols" });
  const baseD = scenario.params.D;
  const hdcMult = Number.isFinite(config.hdcMult) ? config.hdcMult : 1;
  const D = backendId === "hrr" ? baseD : Math.max(1, Math.floor(baseD * hdcMult));
  const entitySpace = backendId === "hrr"
    ? new SymbolSpace({ seed: symbolSeed, D, ids: dataset.entities })
    : new BipolarSpace({ seed: symbolSeed, D, ids: dataset.entities });
  const relationSpace = backendId === "hrr"
    ? new SymbolSpace({ seed: symbolSeed, D, ids: dataset.relations })
    : new BipolarSpace({ seed: symbolSeed, D, ids: dataset.relations });

  const scenarioRng = makeDeterministicRng(globalSeed, `sample:${scenario.id}`);

  let results = [];
  if (dataset.batches) {
    post({ type: "dataset_info", entities: dataset.entities.length, relations: dataset.relations.length, batches: dataset.batches.length });
    results = await runStreaming({ dataset, entitySpace, relationSpace, topM, topK, scenarioRng });
  } else {
    const queries = maybeSampleQueries(dataset.queries, config.maxQueries, scenarioRng);
    post({
      type: "dataset_info",
      facts: dataset.facts.length,
      entities: dataset.entities.length,
      relations: dataset.relations.length,
      queries: queries.length
    });
    results = await runNonStreaming({ dataset, entitySpace, relationSpace, queries, topM, topK });
  }

  post({ type: "result", results });
}

try {
  await main();
} catch (err) {
  post({ type: "error", error: serializeError(err) });
  process.exitCode = 1;
}
