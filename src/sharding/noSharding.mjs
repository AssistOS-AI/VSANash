import { yieldToEventLoop } from "../util/async.mjs";

export async function buildNoSharding({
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
    assignment.set(fact.fact_id, 0);
    kb.addFactToShard(fact, 0, stats);
    if (onProgress && (idx + 1) % progressEvery === 0) onProgress({ phase: "build", done: idx + 1, total: facts.length });
    if (yieldEvery && (idx + 1) % yieldEvery === 0) await yieldToEventLoop();
  }
  return { assignment };
}
