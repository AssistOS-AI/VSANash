import { yieldToEventLoop } from "../util/async.mjs";

function hashStringToUint32(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export async function buildSubjectHash({
  kb,
  facts,
  stats,
  onProgress = null,
  progressEvery = 2000,
  yieldEvery = 1000
}) {
  const assignment = new Map();
  for (let idx = 0; idx < facts.length; idx++) {
    const fact = facts[idx];
    const shardId =
      typeof kb.constructor.subjectHashShardId === "function"
        ? kb.constructor.subjectHashShardId(fact.s, kb.shardCount)
        : (hashStringToUint32(fact.s) % kb.shardCount);
    assignment.set(fact.fact_id, shardId);
    kb.addFactToShard(fact, shardId, stats);
    if (onProgress && (idx + 1) % progressEvery === 0) onProgress({ phase: "build", done: idx + 1, total: facts.length });
    if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
  }
  return { assignment };
}
