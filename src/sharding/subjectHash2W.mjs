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

function shardIdForKey(kb, key, K) {
  if (typeof kb.constructor.subjectHashShardId === "function") return kb.constructor.subjectHashShardId(key, K);
  return hashStringToUint32(key) % K;
}

export async function buildSubjectHash2W({
  kb,
  facts,
  stats,
  salt = "mw2",
  onProgress = null,
  progressEvery = 2000,
  yieldEvery = 1000
}) {
  const assignment = new Map();
  const K = kb.shardCount;

  for (let idx = 0; idx < facts.length; idx++) {
    const fact = facts[idx];

    const shardA = shardIdForKey(kb, fact.s, K);
    let shardB = shardIdForKey(kb, `${salt}\0${fact.s}`, K);
    if (K > 1 && shardB === shardA) shardB = (shardA + 1) % K;

    assignment.set(fact.fact_id, [shardA, shardB]);
    kb.addFactToShard(fact, shardA, stats);
    if (shardB !== shardA) kb.addFactToShard(fact, shardB, stats);

    if (onProgress && (idx + 1) % progressEvery === 0) onProgress({ phase: "build", done: idx + 1, total: facts.length });
    if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
  }

  return { assignment };
}

