import { cosineSim } from "../../src/vsa/complex.mjs";

export function evaluateRanking({ predictedIds, answerIds, k = 10 }) {
  const answers = new Set(answerIds);
  const top1 = predictedIds.length > 0 && answers.has(predictedIds[0]);

  const topK = predictedIds.slice(0, k);
  let hitK = false;
  let hitCount = 0;
  for (const id of topK) {
    if (answers.has(id)) {
      hitK = true;
      hitCount += 1;
    }
  }

  let bestRank = Infinity;
  for (let i = 0; i < predictedIds.length; i++) {
    if (answers.has(predictedIds[i])) {
      bestRank = i + 1;
      break;
    }
  }
  const mrr = bestRank === Infinity ? 0 : 1 / bestRank;

  const setRecallAtK = answerIds.length === 0 ? 0 : hitCount / answerIds.length;

  return { top1, hitK, mrr, setRecallAtK };
}

/**
 * Computes similarity margin for a query result.
 * Margin = similarity to correct answer - similarity to best distractor.
 * A positive margin means cleanup would succeed; larger margins are more robust.
 *
 * @param {Object} queryVec - The retrieved vector y
 * @param {string|string[]} targetIds - The correct answer ID(s)
 * @param {Object} entitySpace - Entity space with getVector(id) method
 * @param {Object} [stats] - Optional stats object
 * @returns {Object} { signalSim, noiseSim, margin }
 */
export function computeMargin(queryVec, targetIds, entitySpace, stats) {
  const targets = Array.isArray(targetIds) ? new Set(targetIds) : new Set([targetIds]);

  let signalSim = -Infinity;
  let noiseSim = -Infinity;

  for (let i = 0; i < entitySpace.ids.length; i++) {
    const id = entitySpace.ids[i];
    const vec = entitySpace.vectors[i];
    const sim = cosineSim(queryVec, vec, stats);

    if (targets.has(id)) {
      if (sim > signalSim) signalSim = sim;
    } else {
      if (sim > noiseSim) noiseSim = sim;
    }
  }

  // Handle edge cases
  if (signalSim === -Infinity) signalSim = 0;
  if (noiseSim === -Infinity) noiseSim = 0;

  return {
    signalSim,
    noiseSim,
    margin: signalSim - noiseSim
  };
}

export function aggregateMetrics(rows) {
  const tieEpsilon = 0.01;
  const agg = {
    n: 0,
    top1: 0,
    hitK: 0,
    mrr: 0,
    setRecallAtK: 0,
    marginMean: 0,
    marginP10: Number.NaN,
    tieRate: Number.NaN,
    negMarginRate: Number.NaN
  };
  const margins = [];
  let tie = 0;
  let neg = 0;
  for (const r of rows) {
    agg.n += 1;
    agg.top1 += r.top1 ? 1 : 0;
    agg.hitK += r.hitK ? 1 : 0;
    agg.mrr += r.mrr;
    agg.setRecallAtK += r.setRecallAtK;

    if (Number.isFinite(r.margin)) {
      const m = r.margin;
      margins.push(m);
      agg.marginMean += m;
      if (m < tieEpsilon) tie += 1;
      if (m < 0) neg += 1;
    }
  }
  if (agg.n === 0) {
    return {
      n: 0,
      top1: 0,
      hitK: 0,
      mrr: 0,
      setRecallAtK: 0,
      marginMean: Number.NaN,
      marginP10: Number.NaN,
      tieRate: Number.NaN,
      negMarginRate: Number.NaN
    };
  }
  if (margins.length) {
    margins.sort((a, b) => a - b);
    const idx = Math.max(0, Math.min(margins.length - 1, Math.floor(0.1 * (margins.length - 1))));
    agg.marginMean /= margins.length;
    agg.marginP10 = margins[idx];
    agg.tieRate = tie / margins.length;
    agg.negMarginRate = neg / margins.length;
  }
  return {
    n: agg.n,
    top1: agg.top1 / agg.n,
    hitK: agg.hitK / agg.n,
    mrr: agg.mrr / agg.n,
    setRecallAtK: agg.setRecallAtK / agg.n,
    marginMean: margins.length ? agg.marginMean : Number.NaN,
    marginP10: agg.marginP10,
    tieRate: agg.tieRate,
    negMarginRate: agg.negMarginRate
  };
}

/**
 * Aggregates margin statistics from an array of margin results.
 * @param {Array<{signalSim, noiseSim, margin}>} margins - Array of margin results
 * @returns {Object} { meanMargin, minMargin, maxMargin, marginStdDev, meanSignalSim, meanNoiseSim }
 */
export function aggregateMargins(margins) {
  if (margins.length === 0) {
    return {
      meanMargin: 0,
      minMargin: 0,
      maxMargin: 0,
      marginStdDev: 0,
      meanSignalSim: 0,
      meanNoiseSim: 0
    };
  }

  let sumMargin = 0;
  let sumSignal = 0;
  let sumNoise = 0;
  let minMargin = Infinity;
  let maxMargin = -Infinity;

  for (const m of margins) {
    sumMargin += m.margin;
    sumSignal += m.signalSim;
    sumNoise += m.noiseSim;
    if (m.margin < minMargin) minMargin = m.margin;
    if (m.margin > maxMargin) maxMargin = m.margin;
  }

  const n = margins.length;
  const meanMargin = sumMargin / n;

  // Compute standard deviation
  let sumSqDiff = 0;
  for (const m of margins) {
    const diff = m.margin - meanMargin;
    sumSqDiff += diff * diff;
  }
  const marginStdDev = Math.sqrt(sumSqDiff / n);

  return {
    meanMargin,
    minMargin,
    maxMargin,
    marginStdDev,
    meanSignalSim: sumSignal / n,
    meanNoiseSim: sumNoise / n
  };
}
