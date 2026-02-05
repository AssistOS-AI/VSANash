import { yieldToEventLoop } from "../util/async.mjs";

function factKey(fact) {
  return `${fact.s}\0${fact.r}`;
}

function argMinIndex(values) {
  let bestIdx = 0;
  let best = values[0] ?? 0;
  for (let i = 1; i < values.length; i++) {
    const v = values[i];
    if (v < best) {
      best = v;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export async function buildKeyPack({
  kb,
  facts,
  stats,
  onProgress = null,
  progressEvery = 2000,
  yieldEvery = 1000
}) {
  const keyToFacts = new Map();
  for (const fact of facts) {
    const key = factKey(fact);
    const list = keyToFacts.get(key);
    if (list) list.push(fact);
    else keyToFacts.set(key, [fact]);
  }

  const groups = [...keyToFacts.entries()].map(([key, list]) => ({ key, list }));
  groups.sort((a, b) => (b.list.length - a.list.length) || a.key.localeCompare(b.key));

  const K = Math.max(1, kb.shardCount);
  const shardLoads = new Array(K).fill(0);
  const assignment = new Map();

  let done = 0;
  for (const g of groups) {
    const shardId = argMinIndex(shardLoads);
    shardLoads[shardId] += g.list.length;
    for (const fact of g.list) {
      assignment.set(fact.fact_id, shardId);
      kb.addFactToShard(fact, shardId, stats);
      done += 1;
      if (onProgress && done % progressEvery === 0) onProgress({ phase: "build", done, total: facts.length });
      if (yieldEvery && done % yieldEvery === 0) await yieldToEventLoop();
    }
  }

  return { assignment };
}
