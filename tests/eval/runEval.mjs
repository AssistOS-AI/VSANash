import os from "node:os";
import { writeFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";

import { DEFAULT_SCENARIOS } from "../../src/eval/scenarios.mjs";
import { LiveLines, createColors, formatFloat, formatSeconds, isColorEnabled, renderTable } from "./ui.mjs";

function parseArgs(argv) {
  const args = {
    scenarios: null,
    out: null,
    fast: true,
    jobs: null,
    plain: false,
    noColor: false,
    backends: null,
    hdcMult: 1,
    loadPenalty: null,
    epsilon: null,
    maxPasses: null,
    candidateShardCount: null,
    healthPenalty: null,
    probeCount: null
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fast") args.fast = true;
    else if (a === "--full") args.fast = false;
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--scenarios") args.scenarios = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--jobs") args.jobs = Number(argv[++i]);
    else if (a === "--plain") args.plain = true;
    else if (a === "--no-color") args.noColor = true;
    else if (a === "--backends") args.backends = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--hdc-mult") args.hdcMult = Number(argv[++i]);
    else if (a === "--load-penalty") args.loadPenalty = Number(argv[++i]);
    else if (a === "--epsilon") args.epsilon = Number(argv[++i]);
    else if (a === "--max-passes") args.maxPasses = Number(argv[++i]);
    else if (a === "--candidate-shards") args.candidateShardCount = Number(argv[++i]);
    else if (a === "--health-penalty") args.healthPenalty = Number(argv[++i]);
    else if (a === "--probe-count") args.probeCount = Number(argv[++i]);
  }
  return args;
}

const STRATEGY_DEFS = [
  { id: "single_memory", label: "Single" },
  { id: "subject_hash", label: "SubjectHash" },
  { id: "relation_hash", label: "RelationHash" },
  { id: "key_hash", label: "KeyHash" },
  { id: "key_pack", label: "KeyPack" },
  { id: "subject_hash_2w", label: "SubjectHash2W" },
  { id: "key_hash_2w", label: "KeyHash2W" },
  { id: "collision_greedy", label: "Greedy" },
  { id: "collision_greedy_2w", label: "Greedy2W" },
  { id: "equilibrium", label: "Nash" },
  { id: "equilibrium_2w", label: "Nash2" }
];

const BACKENDS = [
  {
    id: "hrr",
    label: "VSA-HRR",
    strategies: [
      "single_memory",
      "subject_hash",
      "relation_hash",
      "key_hash",
      "key_pack",
      "subject_hash_2w",
      "key_hash_2w",
      "collision_greedy",
      "collision_greedy_2w",
      "equilibrium",
      "equilibrium_2w"
    ]
  },
  {
    id: "hdc",
    label: "VSA-MAP",
    strategies: ["single_memory", "subject_hash", "relation_hash", "key_hash", "key_pack", "subject_hash_2w", "key_hash_2w"]
  },
  {
    id: "xor_majority",
    label: "VSA-XOR-Majority",
    strategies: ["single_memory", "subject_hash", "relation_hash", "key_hash", "key_pack", "subject_hash_2w", "key_hash_2w"]
  }
];

const STRATEGY_EXPLANATIONS = new Map([
  [
    "single_memory",
    "Stores all facts in one memory (K=1). Useful as a capacity/interference baseline and as a correctness sanity check."
  ],
  [
    "subject_hash",
    "Writes each fact to one shard chosen by a deterministic hash of the subject id. Provides locality without interference-aware optimization."
  ],
  [
    "relation_hash",
    "Writes each fact to one shard chosen by a deterministic hash of the relation id. Provides relation locality and is a strong baseline when relations are stable query anchors."
  ],
  [
    "key_hash",
    "Writes each fact to one shard chosen by a deterministic hash of the (subject, relation) key. Aligns placement with the query key (s,r) at the cost of weaker subject locality."
  ],
  [
    "key_pack",
    "Packs (subject, relation) key groups into shards using load-balanced greedy bin packing. Preserves key locality while reducing shard load imbalance."
  ],
  [
    "subject_hash_2w",
    "Writes each fact to two shards using two independent subject hashes (multi-write replication). Improves redundancy but increases shard load."
  ],
  [
    "key_hash_2w",
    "Writes each fact to two shards using two independent (subject, relation) hashes (multi-write replication). Improves key-level redundancy but increases shard load."
  ],
  [
    "collision_greedy",
    "One-pass interference-aware placement: chooses the shard that maximizes a local retrievability score at write time (with a load penalty)."
  ],
  [
    "collision_greedy_2w",
    "Two-write variant of Greedy: chooses the best two shards under the same local score, then writes the fact to both shards."
  ],
  [
    "equilibrium",
    "Iterative best-response reassignment (Nash-like fixed point) that moves facts to improve a retrieval-based objective while penalizing overloaded shards."
  ],
  [
    "equilibrium_2w",
    "Two-write equilibrium: jointly optimizes two shard slots per fact under a summed retrieval objective, aiming for redundancy without unstable interference."
  ]
]);

function visibleStrategyLabel(strategyId) {
  return STRATEGY_DEFS.find((s) => s.id === strategyId)?.label ?? strategyId;
}

function visibleBackendLabel(backendId) {
  return BACKENDS.find((b) => b.id === backendId)?.label ?? backendId;
}

function labelForSystemId(systemId) {
  const [backendId, strategyId] = String(systemId).split("/", 2);
  if (backendId === "hrr" && strategyId === "equilibrium") return "VSA-Nash";
  if (backendId === "hrr" && strategyId === "equilibrium_2w") return "VSA-Nash2";
  return `${visibleBackendLabel(backendId)}-${visibleStrategyLabel(strategyId)}`;
}

function buildSystemsForScenario(scenario, selectedBackendIds) {
  const allow = selectedBackendIds ? new Set(selectedBackendIds) : null;
  const systems = [];
  for (const b of BACKENDS) {
    if (allow && !allow.has(b.id)) continue;
    if (scenario.corruption && b.id !== "hrr") continue;
    for (const strategyId of b.strategies) {
      systems.push({
        id: `${b.id}/${strategyId}`,
        backendId: b.id,
        strategyId,
        label: labelForSystemId(`${b.id}/${strategyId}`)
      });
    }
  }
  return systems;
}

function scenarioParamLine(s) {
  const p = s.params;
  const parts = [`D=${p.D}`, `K=${p.K}`];
  if (p.facts) parts.push(`facts=${p.facts}`);
  if (p.entities) parts.push(`entities=${p.entities}`);
  if (p.relations) parts.push(`relations=${p.relations}`);
  if (p.topics) parts.push(`topics=${p.topics}`);
  if (p.entities_per_topic) parts.push(`e/topic=${p.entities_per_topic}`);
  if (p.cross_topic_rate !== undefined) parts.push(`cross=${p.cross_topic_rate}`);
  if (p.zipf_s) parts.push(`zipf_s=${p.zipf_s}`);
  if (p.batches) parts.push(`batches=${p.batches}`);
  return parts.join(" ");
}

function bestIsMax(rows, key) {
  let best = -Infinity;
  for (const r of rows) {
    const v = r[key];
    if (!Number.isFinite(v)) continue;
    best = Math.max(best, v);
  }
  return best === -Infinity ? Number.NaN : best;
}

function bestIsMin(rows, key) {
  let best = Infinity;
  for (const r of rows) {
    const v = r[key];
    if (!Number.isFinite(v)) continue;
    best = Math.min(best, v);
  }
  return best === Infinity ? Number.NaN : best;
}

function styleBest(value, best, colors) {
  if (!Number.isFinite(value)) return "-";
  if (value === best) return colors.green(colors.bold(formatFloat(value)));
  return formatFloat(value);
}

function styleMetricName(name, colorFn, colors) {
  return colorFn(colors.bold(name));
}

function styleBestPercent(value, best, colors, digits = 1) {
  if (!Number.isFinite(value)) return "-";
  if (value === best) return colors.green(colors.bold(formatPercent(value, digits)));
  return formatPercent(value, digits);
}

function styleBestSigned(value, best, colors, digits = 4) {
  if (!Number.isFinite(value)) return "-";
  if (value === best) return colors.green(colors.bold(formatSignedFloat(value, digits)));
  return formatSignedFloat(value, digits);
}

function formatMB(bytes) {
  if (!Number.isFinite(bytes)) return "-";
  const mb = bytes / (1024 * 1024);
  if (mb < 10) return `${mb.toFixed(2)}MB`;
  if (mb < 100) return `${mb.toFixed(1)}MB`;
  return `${mb.toFixed(0)}MB`;
}

function formatPercent(x, digits = 1) {
  if (!Number.isFinite(x)) return "-";
  return `${(x * 100).toFixed(digits)}%`;
}

function formatSignedFloat(x, digits = 4) {
  if (!Number.isFinite(x)) return "-";
  const s = formatFloat(x, digits);
  return x >= 0 ? `+${s}` : s;
}

function qualityScore(metrics) {
  if (!metrics) return Number.NaN;
  const parts = [metrics.top1, metrics.hitK, metrics.mrr, metrics.setRecallAtK];
  let sum = 0;
  let n = 0;
  for (const v of parts) {
    if (!Number.isFinite(v)) continue;
    sum += v;
    n += 1;
  }
  return n === 0 ? Number.NaN : sum / n;
}

function styleBestSmall(value, best, colors, fmt = formatMB) {
  if (!Number.isFinite(value)) return "-";
  if (value === best) return colors.green(colors.bold(fmt(value)));
  return fmt(value);
}

function styleWorstTime(value, best, colors) {
  if (!Number.isFinite(value)) return "-";
  if (value === best) return colors.green(colors.bold(formatSeconds(value)));
  return formatSeconds(value);
}

function flatten(arrs) {
  const out = [];
  for (const a of arrs) for (const x of a) out.push(x);
  return out;
}

async function mapLimit(items, limit, fn) {
  const n = items.length;
  const out = new Array(n);
  let next = 0;

  const workers = Array.from({ length: Math.max(1, Math.min(limit, n)) }, async () => {
    while (true) {
      const idx = next++;
      if (idx >= n) return;
      out[idx] = await fn(items[idx], idx);
    }
  });

  await Promise.all(workers);
  return out;
}

function spawnSystemWorker({ scenario, system, config, onMessage }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./workerStrategy.mjs", import.meta.url), {
      workerData: { scenario, backendId: system.backendId, strategyId: system.strategyId, systemId: system.id, config },
      type: "module"
    });

    let resolved = false;

    worker.on("message", (msg) => {
      onMessage?.(msg);
      if (msg && msg.type === "result") {
        resolved = true;
        resolve(msg.results);
      }
      if (msg && msg.type === "error") {
        resolved = true;
        reject(Object.assign(new Error(msg.error?.message ?? "Worker error"), { cause: msg.error }));
      }
    });

    worker.on("error", (err) => {
      if (resolved) return;
      resolved = true;
      reject(err);
    });

    worker.on("exit", (code) => {
      if (resolved) return;
      if (code === 0) return;
      resolved = true;
      reject(new Error(`Worker exited with code ${code} (${system.id}, ${scenario.id})`));
    });
  });
}

function renderProgressMessage(state) {
  if (state.error) return `error: ${state.error.message ?? String(state.error)}`;
  if (state.progress?.kind === "build") {
    const p = state.progress.progress;
    if (!p) return "build";
    if (p.phase === "init") return `init ${p.done}/${p.total}`;
    if (p.phase === "build") return `build ${p.done}/${p.total}`;
    if (p.phase === "pass_start") return `pass ${p.pass}/${p.maxPasses} start`;
    if (p.phase === "pass_progress") return `pass ${p.pass} ${p.done}/${p.total} moves=${p.moves}`;
    if (p.phase === "pass_end") return `pass ${p.pass} end moves=${p.moves}`;
    return `${p.phase}`;
  }
  if (state.progress?.kind === "eval") {
    const p = state.progress;
    const stage = p.stage ? `${p.stage} ` : "";
    return `eval ${stage}${p.done}/${p.total}`;
  }
  if (state.phase) {
    const detail = state.detail ? ` ${state.detail}` : "";
    return `${state.phase}${detail}`;
  }
  return "waiting";
}

function renderLinePrefix(system, state, colors) {
  const label = system.label;
  if (state.error) return colors.red(`✗ ${label}`);
  if (state.done) return colors.green(`✓ ${label}`);
  return colors.cyan(`… ${label}`);
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const it of items) {
    const key = keyFn(it);
    const arr = map.get(key);
    if (arr) arr.push(it);
    else map.set(key, [it]);
  }
  return map;
}

function printLegendBlock(lines, colors) {
  if (!lines || lines.length === 0) return;
  console.log(colors.cyan(colors.bold("Legend")));
  for (const line of lines) console.log(line);
}

function printScenarioTables({ scenario, rows, topK, topM, colors, systemById }) {
  if (rows.length === 0) return;

  const evalType = scenario.eval;
  const labelForSystem = (id) => systemById?.get(id)?.label ?? id;
  const orderedSystemIds = (present) => {
    if (systemById) {
      const out = [];
      for (const id of systemById.keys()) if (present.has(id)) out.push(id);
      for (const id of present) if (!systemById.has(id)) out.push(id);
      return out;
    }
    return [...present].sort();
  };

  if (rows.some((r) => r.batch)) {
    const bySys = groupBy(rows, (r) => r.system);
    const present = new Set(bySys.keys());
    const order = orderedSystemIds(present);
    const batchMax = Math.max(...rows.map((r) => r.batch ?? 0));
    const batchMin = Math.min(...rows.map((r) => r.batch ?? 0));

    const tableRows = [];
    for (const sysId of order) {
      const list = (bySys.get(sysId) ?? []).slice().sort((a, b) => (a.batch ?? 0) - (b.batch ?? 0));
      const first = list.find((r) => r.batch === batchMin);
      const last = list.find((r) => r.batch === batchMax);
      if (!first || !last) continue;
      tableRows.push({
        system: sysId,
        D: last.D,
        b1: first.metrics.top1,
        bN: last.metrics.top1,
        delta: last.metrics.top1 - first.metrics.top1,
        qN: qualityScore(last.metrics),
        hitK: last.metrics.hitK,
        mrr: last.metrics.mrr,
        set: last.metrics.setRecallAtK,
        mgnP10: last.metrics.marginP10,
        tie: last.metrics.tieRate,
        route: last.routeHitRate,
        mem: last.memBytes,
        buildMs: last.buildMs,
        evalMs: last.evalMs
      });
    }

    tableRows.sort((a, b) => {
      const aq = Number.isFinite(a.qN) ? a.qN : -Infinity;
      const bq = Number.isFinite(b.qN) ? b.qN : -Infinity;
      if (bq !== aq) return bq - aq;
      const at = Number.isFinite(a.bN) ? a.bN : -Infinity;
      const bt = Number.isFinite(b.bN) ? b.bN : -Infinity;
      if (bt !== at) return bt - at;
      return (Number.isFinite(a.evalMs) ? a.evalMs : Infinity) - (Number.isFinite(b.evalMs) ? b.evalMs : Infinity);
    });

    const bestSys = tableRows[0]?.system ?? null;
    const worstSys = tableRows[tableRows.length - 1]?.system ?? null;

    const bestQN = bestIsMax(tableRows, "qN");
    const bestTop1 = bestIsMax(tableRows, "bN");
    const bestHitK = bestIsMax(tableRows, "hitK");
    const bestMrr = bestIsMax(tableRows, "mrr");
    const bestSet = bestIsMax(tableRows, "set");
    const bestMgn = bestIsMax(tableRows, "mgnP10");
    const bestTie = bestIsMin(tableRows, "tie");
    const bestRoute = bestIsMax(tableRows, "route");
    const bestMem = bestIsMin(tableRows, "mem");
    const bestBuild = bestIsMin(tableRows, "buildMs");
    const bestEval = bestIsMin(tableRows, "evalMs");

    const headers = [
      "#",
      "System",
      "D",
      `Top1 b${batchMin}`,
      `Top1 b${batchMax}`,
      "ΔTop1",
      `Q b${batchMax}`,
      `Hit@${topK}`,
      "MRR",
      `SetRec@${topK}`,
      "MgnP10",
      "Tie%",
      `Route@${topM}`,
      "Mem",
      "Build",
      "Eval"
    ];
    const align = [
      "right",
      "left",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right"
    ];
    const trows = tableRows.map((r, idx) => {
      let sysLabel = labelForSystem(r.system);
      if (r.system === bestSys) sysLabel = colors.green(colors.bold(sysLabel));
      else if (r.system === worstSys) sysLabel = colors.red(colors.bold(sysLabel));
      return [
        String(idx + 1),
        sysLabel,
        String(r.D),
        formatFloat(r.b1),
        styleBest(r.bN, bestTop1, colors),
        (r.delta >= 0 ? "+" : "") + formatFloat(r.delta, 4),
        styleBest(r.qN, bestQN, colors),
        styleBest(r.hitK, bestHitK, colors),
        styleBest(r.mrr, bestMrr, colors),
        styleBest(r.set, bestSet, colors),
        styleBest(r.mgnP10, bestMgn, colors),
        styleBestSmall(r.tie, bestTie, colors, (x) => formatPercent(x, 1)),
        evalType === "single_hop" ? styleBest(r.route, bestRoute, colors) : "-",
        styleBestSmall(r.mem, bestMem, colors),
        styleWorstTime(r.buildMs, bestBuild, colors),
        styleWorstTime(r.evalMs, bestEval, colors)
      ];
    });

    console.log(colors.bold(`Streaming summary (final batch ${batchMax}/${batchMax})`));
    console.log(renderTable({ headers, rows: trows, align, colors }));
    const Q = styleMetricName("Q", colors.magenta, colors);
    const Top1 = styleMetricName("Top1", colors.cyan, colors);
    const HitK = styleMetricName(`Hit@${topK}`, colors.cyan, colors);
    const MRR = styleMetricName("MRR", colors.cyan, colors);
    const SetRec = styleMetricName(`SetRec@${topK}`, colors.cyan, colors);
    const DeltaTop1 = styleMetricName("ΔTop1", colors.yellow, colors);
    const MgnP10 = styleMetricName("MgnP10", colors.yellow, colors);
    const Tie = styleMetricName("Tie%", colors.yellow, colors);
    const Route = styleMetricName(`Route@${topM}`, colors.blue, colors);

    printLegendBlock(
      [
        `${Q} ranks systems at the final batch (higher is better). ${Q} = mean(${Top1}, ${HitK}, ${MRR}, ${SetRec}).`,
        `${DeltaTop1} = ${Top1}(final batch) − ${Top1}(first batch). More negative means interference grows faster as facts accumulate.`,
        `${MgnP10}/${Tie} use margin = best(correct) − best(distractor). ${MgnP10} is the 10th percentile; ${Tie} is P(margin < 0.01).`,
        `${MgnP10}↑ and ${Tie}↓ mean more cleanup headroom before interference dominates.`,
        ...(evalType === "single_hop" ? [`${Route} is router hit-rate (higher is better).`] : []),
        ...(bestSys && worstSys
          ? [
              `${colors.green(colors.bold("Best"))} by ${Q}: ${colors.green(colors.bold(labelForSystem(bestSys)))}.`,
              `${colors.red(colors.bold("Worst"))} by ${Q}: ${colors.red(colors.bold(labelForSystem(worstSys)))}.`
            ]
          : [])
      ],
      colors
    );
    return;
  }

  if (scenario.corruption) {
    const byCorr = groupBy(rows, (r) => r.corruption ?? "none");
    const corrKeys = [...byCorr.keys()].sort((a, b) => {
      if (a === "none") return -1;
      if (b === "none") return 1;
      return a.localeCompare(b);
    });

    for (const corr of corrKeys) {
      const raw = byCorr.get(corr) ?? [];
      const bySys = new Map(raw.map((r) => [r.system, r]));
      const order = orderedSystemIds(new Set(bySys.keys()));
      const list = order.map((id) => bySys.get(id)).filter(Boolean);

      const tableRows = list.map((r) => ({
        system: r.system,
        D: r.D,
        q: qualityScore(r.metrics),
        top1: r.metrics.top1,
        hitK: r.metrics.hitK,
        mrr: r.metrics.mrr,
        set: r.metrics.setRecallAtK,
        mgnP10: r.metrics.marginP10,
        tie: r.metrics.tieRate,
        route: r.routeHitRate,
        mem: r.memBytes,
        buildMs: r.buildMs,
        evalMs: r.evalMs
      }));

      tableRows.sort((a, b) => {
        const aq = Number.isFinite(a.q) ? a.q : -Infinity;
        const bq = Number.isFinite(b.q) ? b.q : -Infinity;
        if (bq !== aq) return bq - aq;
        const at = Number.isFinite(a.top1) ? a.top1 : -Infinity;
        const bt = Number.isFinite(b.top1) ? b.top1 : -Infinity;
        if (bt !== at) return bt - at;
        return (Number.isFinite(a.evalMs) ? a.evalMs : Infinity) - (Number.isFinite(b.evalMs) ? b.evalMs : Infinity);
      });

      const bestSys = tableRows[0]?.system ?? null;
      const worstSys = tableRows[tableRows.length - 1]?.system ?? null;

      const bestQ = bestIsMax(tableRows, "q");
      const bestTop1 = bestIsMax(tableRows, "top1");
      const bestHitK = bestIsMax(tableRows, "hitK");
      const bestMrr = bestIsMax(tableRows, "mrr");
      const bestSet = bestIsMax(tableRows, "set");
      const bestMgn = bestIsMax(tableRows, "mgnP10");
      const bestTie = bestIsMin(tableRows, "tie");
      const bestRoute = bestIsMax(tableRows, "route");
      const bestMem = bestIsMin(tableRows, "mem");
      const bestBuild = bestIsMin(tableRows, "buildMs");
      const bestEval = bestIsMin(tableRows, "evalMs");

      const headers = [
        "#",
        "System",
        "D",
        "Q",
        "Top1",
        `Hit@${topK}`,
        "MRR",
        `SetRec@${topK}`,
        "MgnP10",
        "Tie%",
        `Route@${topM}`,
        "Mem",
        "Build",
        "Eval"
      ];
      const align = ["right", "left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"];
      const trows = tableRows.map((r, idx) => {
        let sysLabel = labelForSystem(r.system);
        if (r.system === bestSys) sysLabel = colors.green(colors.bold(sysLabel));
        else if (r.system === worstSys) sysLabel = colors.red(colors.bold(sysLabel));
        return [
          String(idx + 1),
          sysLabel,
          String(r.D),
          styleBest(r.q, bestQ, colors),
          styleBest(r.top1, bestTop1, colors),
          styleBest(r.hitK, bestHitK, colors),
          styleBest(r.mrr, bestMrr, colors),
          styleBest(r.set, bestSet, colors),
          styleBest(r.mgnP10, bestMgn, colors),
          styleBestSmall(r.tie, bestTie, colors, (x) => formatPercent(x, 1)),
          evalType === "single_hop" ? styleBest(r.route, bestRoute, colors) : "-",
          styleBestSmall(r.mem, bestMem, colors),
          styleWorstTime(r.buildMs, bestBuild, colors),
          styleWorstTime(r.evalMs, bestEval, colors)
        ];
      });

      const title = corr === "none" ? "Corruption: none (baseline)" : `Corruption: ${corr}`;
      console.log(colors.bold(title));
      console.log(renderTable({ headers, rows: trows, align, colors }));
      const Q = styleMetricName("Q", colors.magenta, colors);
      const Top1 = styleMetricName("Top1", colors.cyan, colors);
      const HitK = styleMetricName(`Hit@${topK}`, colors.cyan, colors);
      const MRR = styleMetricName("MRR", colors.cyan, colors);
      const SetRec = styleMetricName(`SetRec@${topK}`, colors.cyan, colors);
      const MgnP10 = styleMetricName("MgnP10", colors.yellow, colors);
      const Tie = styleMetricName("Tie%", colors.yellow, colors);
      const Route = styleMetricName(`Route@${topM}`, colors.blue, colors);

      printLegendBlock(
        [
          `${Q} ranks systems (higher is better). ${Q} = mean(${Top1}, ${HitK}, ${MRR}, ${SetRec}).`,
          `${MgnP10}/${Tie} use margin = best(correct) − best(distractor). ${MgnP10} is the 10th percentile; ${Tie} is P(margin < 0.01).`,
          `${MgnP10}↑ and ${Tie}↓ mean more cleanup headroom before interference dominates.`,
          ...(evalType === "single_hop" ? [`${Route} is router hit-rate (higher is better).`] : []),
          ...(bestSys && worstSys
            ? [
                `${colors.green(colors.bold("Best"))} by ${Q}: ${colors.green(colors.bold(labelForSystem(bestSys)))}.`,
                `${colors.red(colors.bold("Worst"))} by ${Q}: ${colors.red(colors.bold(labelForSystem(worstSys)))}.`
              ]
            : [])
        ],
        colors
      );
      console.log("");
    }
    return;
  }

  const bySys = new Map(rows.map((r) => [r.system, r]));
  const order = orderedSystemIds(new Set(bySys.keys()));
  const list = order.map((id) => bySys.get(id)).filter(Boolean);

  const tableRows = list.map((r) => ({
    system: r.system,
    D: r.D,
    q: qualityScore(r.metrics),
    top1: r.metrics.top1,
    hitK: r.metrics.hitK,
    mrr: r.metrics.mrr,
    set: r.metrics.setRecallAtK,
    mgnP10: r.metrics.marginP10,
    tie: r.metrics.tieRate,
    route: r.routeHitRate,
    mem: r.memBytes,
    buildMs: r.buildMs,
    evalMs: r.evalMs
  }));

  tableRows.sort((a, b) => {
    const aq = Number.isFinite(a.q) ? a.q : -Infinity;
    const bq = Number.isFinite(b.q) ? b.q : -Infinity;
    if (bq !== aq) return bq - aq;
    const at = Number.isFinite(a.top1) ? a.top1 : -Infinity;
    const bt = Number.isFinite(b.top1) ? b.top1 : -Infinity;
    if (bt !== at) return bt - at;
    const ah = Number.isFinite(a.hitK) ? a.hitK : -Infinity;
    const bh = Number.isFinite(b.hitK) ? b.hitK : -Infinity;
    if (bh !== ah) return bh - ah;
    const am = Number.isFinite(a.mrr) ? a.mrr : -Infinity;
    const bm = Number.isFinite(b.mrr) ? b.mrr : -Infinity;
    if (bm !== am) return bm - am;
    return (Number.isFinite(a.evalMs) ? a.evalMs : Infinity) - (Number.isFinite(b.evalMs) ? b.evalMs : Infinity);
  });

  const bestSys = tableRows[0]?.system ?? null;
  const worstSys = tableRows[tableRows.length - 1]?.system ?? null;

  const bestQ = bestIsMax(tableRows, "q");
  const bestTop1 = bestIsMax(tableRows, "top1");
  const bestHitK = bestIsMax(tableRows, "hitK");
  const bestMrr = bestIsMax(tableRows, "mrr");
  const bestSet = bestIsMax(tableRows, "set");
  const bestMgn = bestIsMax(tableRows, "mgnP10");
  const bestTie = bestIsMin(tableRows, "tie");
  const bestRoute = bestIsMax(tableRows, "route");
  const bestMem = bestIsMin(tableRows, "mem");
  const bestBuild = bestIsMin(tableRows, "buildMs");
  const bestEval = bestIsMin(tableRows, "evalMs");

  const headers = [
    "#",
    "System",
    "D",
    "Q",
    "Top1",
    `Hit@${topK}`,
    "MRR",
    `SetRec@${topK}`,
    "MgnP10",
    "Tie%",
    `Route@${topM}`,
    "Mem",
    "Build",
    "Eval"
  ];
  const align = ["right", "left", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right", "right"];

  const trows = tableRows.map((r, idx) => {
    let sysLabel = labelForSystem(r.system);
    if (r.system === bestSys) sysLabel = colors.green(colors.bold(sysLabel));
    else if (r.system === worstSys) sysLabel = colors.red(colors.bold(sysLabel));
    return [
      String(idx + 1),
      sysLabel,
      String(r.D),
      styleBest(r.q, bestQ, colors),
      styleBest(r.top1, bestTop1, colors),
      styleBest(r.hitK, bestHitK, colors),
      styleBest(r.mrr, bestMrr, colors),
      styleBest(r.set, bestSet, colors),
      styleBest(r.mgnP10, bestMgn, colors),
      styleBestSmall(r.tie, bestTie, colors, (x) => formatPercent(x, 1)),
      evalType === "single_hop" ? styleBest(r.route, bestRoute, colors) : "-",
      styleBestSmall(r.mem, bestMem, colors),
      styleWorstTime(r.buildMs, bestBuild, colors),
      styleWorstTime(r.evalMs, bestEval, colors)
    ];
  });

  console.log(renderTable({ headers, rows: trows, align, colors }));
  const Q = styleMetricName("Q", colors.magenta, colors);
  const Top1 = styleMetricName("Top1", colors.cyan, colors);
  const HitK = styleMetricName(`Hit@${topK}`, colors.cyan, colors);
  const MRR = styleMetricName("MRR", colors.cyan, colors);
  const SetRec = styleMetricName(`SetRec@${topK}`, colors.cyan, colors);
  const MgnP10 = styleMetricName("MgnP10", colors.yellow, colors);
  const Tie = styleMetricName("Tie%", colors.yellow, colors);
  const Route = styleMetricName(`Route@${topM}`, colors.blue, colors);

  printLegendBlock(
    [
      `${Q} ranks systems (higher is better). ${Q} = mean(${Top1}, ${HitK}, ${MRR}, ${SetRec}).`,
      `${MgnP10}/${Tie} use margin = best(correct) − best(distractor). ${MgnP10} is the 10th percentile; ${Tie} is P(margin < 0.01).`,
      `${MgnP10}↑ and ${Tie}↓ mean more cleanup headroom before interference dominates.`,
      ...(evalType === "single_hop" ? [`${Route} is router hit-rate (higher is better).`] : []),
      ...(bestSys && worstSys
        ? [
            `${colors.green(colors.bold("Best"))} by ${Q}: ${colors.green(colors.bold(labelForSystem(bestSys)))}.`,
            `${colors.red(colors.bold("Worst"))} by ${Q}: ${colors.red(colors.bold(labelForSystem(worstSys)))}.`
          ]
        : [])
    ],
    colors
  );
}

async function main() {
  const args = parseArgs(process.argv);
  const scenarios = args.scenarios ? DEFAULT_SCENARIOS.filter((s) => args.scenarios.includes(s.id)) : DEFAULT_SCENARIOS;

  const globalSeed = "eval:2026-02-05";
  const topM = args.fast ? 2 : 3;
  const topK = 10;
  const maxQueries = args.fast ? 300 : 1000;
  const jobsDefault = Math.min(os.cpus().length, 4);
  const jobs = Number.isFinite(args.jobs) && args.jobs > 0 ? Math.floor(args.jobs) : jobsDefault;

  const loadPenalty = Number.isFinite(args.loadPenalty) ? args.loadPenalty : 1e-4;
  const epsilon = Number.isFinite(args.epsilon) ? args.epsilon : 1e-4;
  const maxPasses = Number.isFinite(args.maxPasses) ? args.maxPasses : (args.fast ? 3 : 6);
  const candidateShardCount = Number.isFinite(args.candidateShardCount) ? args.candidateShardCount : (args.fast ? 4 : 6);
  const healthPenalty = Number.isFinite(args.healthPenalty) ? args.healthPenalty : 0.0;
  const probeCount = Number.isFinite(args.probeCount) ? Math.max(0, Math.floor(args.probeCount)) : 15;

  const colors = createColors(isColorEnabled(process.stdout) && !args.noColor);
  const showLive = process.stdout.isTTY && !args.plain;
  const selectedBackends = args.backends ?? BACKENDS.map((b) => b.id);

  const backendLabels = selectedBackends.map((b) => visibleBackendLabel(b)).join(", ");
  const hdcMult = Number.isFinite(args.hdcMult) ? args.hdcMult : 1;

  console.log(colors.bold("VSA Sharded KB Evaluation"));
  console.log(
    `${colors.gray("mode=")}${args.fast ? "fast" : "full"}  ${colors.gray("scenarios=")}${scenarios.length}  ${colors.gray("jobs=")}${jobs}  ${colors.gray("seed=")}${globalSeed}`
  );
  console.log(colors.gray(`backends=${backendLabels}${selectedBackends.some((b) => b !== "hrr") ? `  hdcMult=${hdcMult}` : ""}`));
  console.log(colors.gray(`query: topM=${topM} topK=${topK} maxQueries=${maxQueries}`));
  console.log(
    colors.gray(
      `equilibrium: maxPasses=${maxPasses} epsilon=${epsilon} candidateShards=${candidateShardCount} loadPenalty=${loadPenalty} healthPenalty=${healthPenalty} probes=${probeCount}`
    )
  );
  console.log(colors.gray("Legend is printed below each table. Tip: add --out results.json for machine-readable output."));
  console.log("");

  const config = {
    globalSeed,
    fast: args.fast,
    topM,
    topK,
    maxQueries,
    hdcMult,
    loadPenalty,
    epsilon,
    maxPasses,
    candidateShardCount,
    healthPenalty,
    probeCount
  };
  const allResults = [];

  for (let sIdx = 0; sIdx < scenarios.length; sIdx++) {
    const scenario = scenarios[sIdx];
    const scenarioTitle = `Scenario ${sIdx + 1}/${scenarios.length}: ${scenario.id} (${scenario.generator}/${scenario.eval})`;
    console.log(colors.bold(scenarioTitle));
    console.log(colors.gray(scenarioParamLine(scenario)));
    if (scenario.corruption) console.log(colors.gray(`corruption=${scenario.corruption.type} rates=${scenario.corruption.rates.join(",")}`));
    if (scenario.purpose) console.log(colors.gray(scenario.purpose));
    console.log("");

    const systems = buildSystemsForScenario(scenario, args.backends);
    const systemById = new Map(systems.map((s) => [s.id, s]));
    const systemIds = systems.map((s) => s.id);
    const live = new LiveLines({
      lineIds: systemIds,
      useColor: isColorEnabled(process.stdout) && !args.noColor,
      prefixWidth: 32,
      forcePlain: !showLive
    });
    const stateBySystem = new Map(systemIds.map((id) => [id, { done: false, error: null, phase: "starting", detail: null, progress: null }]));

    const init = new Map();
    for (const sys of systems) {
      init.set(sys.id, { prefix: renderLinePrefix(sys, stateBySystem.get(sys.id), live.colors), message: "starting" });
    }
    live.start(init);

    const perSystem = await mapLimit(systems, jobs, async (system) => {
      const onMessage = (msg) => {
        const st = stateBySystem.get(msg.systemId);
        if (!st) return;

        let shouldRender = false;
        if (msg.type === "phase") {
          st.phase = msg.phase;
          st.detail = msg.detail ?? null;
          st.progress = null;
          shouldRender = true;
        } else if (msg.type === "progress") {
          if (!showLive) {
            if (msg.kind === "build") {
              const phase = msg.progress?.phase ?? null;
              if (!phase) return;
              const allow = new Set(["init", "build", "pass_start", "pass_progress", "pass_end"]);
              if (!allow.has(phase)) return;
            } else if (msg.kind === "eval") {
              const done = msg.done;
              const total = msg.total;
              if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return;
              const first = Math.min(100, total);
              if (done !== total && done !== first && done % 500 !== 0) return;
            } else {
              return;
            }
          }
          st.progress = msg;
          st.phase = msg.kind;
          st.detail = null;
          shouldRender = true;
        } else if (msg.type === "dataset_info") {
          st.datasetInfo = msg;
        }

        if (!shouldRender) return;
        const prefix = renderLinePrefix(system, st, live.colors);
        const message = renderProgressMessage(st);
        live.update(system.id, { prefix, message });
      };

      try {
        const out = await spawnSystemWorker({ scenario, system, config, onMessage });
        const st = stateBySystem.get(system.id);
        st.done = true;
        st.phase = "done";
        st.progress = null;
        const prefix = renderLinePrefix(system, st, live.colors);
        const message = `done (${out.length} row${out.length === 1 ? "" : "s"})`;
        live.update(system.id, { prefix, message });
        return out;
      } catch (err) {
        const st = stateBySystem.get(system.id);
        st.error = err;
        const prefix = renderLinePrefix(system, st, live.colors);
        live.update(system.id, { prefix, message: renderProgressMessage(st) });
        return [];
      }
    });

    live.end();

    const scenarioRows = flatten(perSystem);
    for (const r of scenarioRows) allResults.push(r);

    const info = [...stateBySystem.values()].map((s) => s.datasetInfo).find(Boolean);
    if (info) {
      const parts = [];
      if (info.facts !== undefined) parts.push(`facts=${info.facts}`);
      if (info.entities !== undefined) parts.push(`entities=${info.entities}`);
      if (info.relations !== undefined) parts.push(`relations=${info.relations}`);
      if (info.queries !== undefined) parts.push(`queries=${info.queries}`);
      if (info.batches !== undefined) parts.push(`batches=${info.batches}`);
      if (parts.length) console.log(colors.gray(parts.join("  ")));
      console.log("");
    }

    if (scenarioRows.length === 0) {
      console.log(colors.red("No results for this scenario (all strategies failed)."));
      console.log("");
      continue;
    }

    printScenarioTables({ scenario, rows: scenarioRows, topK, topM, colors, systemById });
    console.log("");
  }

  console.log(colors.bold("Overall summary (average across non-corruption, non-streaming scenarios)"));
  const baseRows = allResults.filter((r) => !r.batch && !r.corruption && !DEFAULT_SCENARIOS.find((s) => s.id === r.scenario)?.corruption);
  const bySys = groupBy(baseRows, (r) => r.system ?? `${r.backend}/${r.strategy}`);
  const summary = [];
  for (const [system, list] of bySys.entries()) {
    if (list.length === 0) continue;
    const avgMetric = (key) => {
      let sum = 0;
      let n = 0;
      for (const r of list) {
        const v = r.metrics?.[key];
        if (!Number.isFinite(v)) continue;
        sum += v;
        n += 1;
      }
      return n === 0 ? Number.NaN : sum / n;
    };
    const avg = (key) => {
      let sum = 0;
      let n = 0;
      for (const r of list) {
        const v = r[key];
        if (!Number.isFinite(v)) continue;
        sum += v;
        n += 1;
      }
      return n === 0 ? Number.NaN : sum / n;
    };

    const lowRow = list.find((r) => r.scenario === "S01_basic_low_load") ?? null;
    const highRow = list.find((r) => r.scenario === "S02_basic_high_load") ?? null;
    const qLow = lowRow ? qualityScore(lowRow.metrics) : Number.NaN;
    const qHigh = highRow ? qualityScore(highRow.metrics) : Number.NaN;
    const deltaQ = Number.isFinite(qLow) && Number.isFinite(qHigh) ? qHigh - qLow : Number.NaN;
    const retention = Number.isFinite(qLow) && Number.isFinite(qHigh) && qLow !== 0 ? (qHigh / qLow) : Number.NaN;
    summary.push({
      system,
      top1: avgMetric("top1"),
      hitK: avgMetric("hitK"),
      mrr: avgMetric("mrr"),
      set: avgMetric("setRecallAtK"),
      mgnP10: avgMetric("marginP10"),
      tie: avgMetric("tieRate"),
      qLow,
      qHigh,
      retention,
      deltaQ,
      mgnHigh: highRow?.metrics?.marginP10 ?? Number.NaN,
      tieHigh: highRow?.metrics?.tieRate ?? Number.NaN,
      mem: avg("memBytes"),
      buildMs: avg("buildMs"),
      evalMs: avg("evalMs")
    });
  }
  if (summary.length) {
    for (const r of summary) r.q = qualityScore({ top1: r.top1, hitK: r.hitK, mrr: r.mrr, setRecallAtK: r.set });
    summary.sort((a, b) => {
      const aq = Number.isFinite(a.q) ? a.q : -Infinity;
      const bq = Number.isFinite(b.q) ? b.q : -Infinity;
      if (bq !== aq) return bq - aq;
      const at = Number.isFinite(a.top1) ? a.top1 : -Infinity;
      const bt = Number.isFinite(b.top1) ? b.top1 : -Infinity;
      if (bt !== at) return bt - at;
      return (Number.isFinite(a.evalMs) ? a.evalMs : Infinity) - (Number.isFinite(b.evalMs) ? b.evalMs : Infinity);
    });

    const bestSys = summary[0]?.system ?? null;
    const worstSys = summary[summary.length - 1]?.system ?? null;

    const bestQ = bestIsMax(summary, "q");
    const bestTop1 = bestIsMax(summary, "top1");
    const bestHitK = bestIsMax(summary, "hitK");
    const bestMrr = bestIsMax(summary, "mrr");
    const bestSet = bestIsMax(summary, "set");
    const bestMgn = bestIsMax(summary, "mgnP10");
    const bestTie = bestIsMin(summary, "tie");
    const bestMem = bestIsMin(summary, "mem");
    const bestBuild = bestIsMin(summary, "buildMs");
    const bestEval = bestIsMin(summary, "evalMs");
    const includeScalingCols = summary.some((r) => Number.isFinite(r.qHigh) && Number.isFinite(r.deltaQ));
    const bestQHigh = includeScalingCols ? bestIsMax(summary, "qHigh") : Number.NaN;
    const bestDeltaQ = includeScalingCols ? bestIsMax(summary, "deltaQ") : Number.NaN;

    const headers = [
      "#",
      "System",
      "Q",
      "Top1",
      `Hit@${topK}`,
      "MRR",
      `SetRec@${topK}`,
      "MgnP10",
      "Tie%",
      ...(includeScalingCols ? ["Q high", "ΔQ"] : []),
      "Mem",
      "Build",
      "Eval"
    ];
    const align = [
      "right",
      "left",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      "right",
      ...(includeScalingCols ? ["right", "right"] : []),
      "right",
      "right",
      "right"
    ];
    const rows = summary.map((r, idx) => {
      let sysLabel = labelForSystemId(r.system);
      if (r.system === bestSys) sysLabel = colors.green(colors.bold(sysLabel));
      else if (r.system === worstSys) sysLabel = colors.red(colors.bold(sysLabel));
      const base = [
        String(idx + 1),
        sysLabel,
        styleBest(r.q, bestQ, colors),
        styleBest(r.top1, bestTop1, colors),
        styleBest(r.hitK, bestHitK, colors),
        styleBest(r.mrr, bestMrr, colors),
        styleBest(r.set, bestSet, colors),
        styleBest(r.mgnP10, bestMgn, colors),
        styleBestSmall(r.tie, bestTie, colors, (x) => formatPercent(x, 1)),
      ];
      if (includeScalingCols) {
        base.push(styleBest(r.qHigh, bestQHigh, colors));
        base.push(styleBestSigned(r.deltaQ, bestDeltaQ, colors, 4));
      }
      base.push(styleBestSmall(r.mem, bestMem, colors));
      base.push(styleWorstTime(r.buildMs, bestBuild, colors));
      base.push(styleWorstTime(r.evalMs, bestEval, colors));
      return base;
    });
    console.log(renderTable({ headers, rows, align, colors }));

    const includedScenarioIds = [...new Set(baseRows.map((r) => r.scenario))].sort();
    if (includedScenarioIds.length) console.log(colors.dim(`Included scenarios: ${includedScenarioIds.join(", ")}`));

    const Q = styleMetricName("Q", colors.magenta, colors);
    const Top1 = styleMetricName("Top1", colors.cyan, colors);
    const HitK = styleMetricName(`Hit@${topK}`, colors.cyan, colors);
    const MRR = styleMetricName("MRR", colors.cyan, colors);
    const SetRec = styleMetricName(`SetRec@${topK}`, colors.cyan, colors);
    const MgnP10 = styleMetricName("MgnP10", colors.yellow, colors);
    const Tie = styleMetricName("Tie%", colors.yellow, colors);
    const QHigh = styleMetricName("Q high", colors.magenta, colors);
    const DeltaQ = styleMetricName("ΔQ", colors.yellow, colors);

    const legendLines = [
      `${Q} ranks systems (higher is better). ${Q} = mean(${Top1}, ${HitK}, ${MRR}, ${SetRec}).`,
      `${MgnP10}/${Tie} use margin = best(correct) − best(distractor). ${MgnP10} is the 10th percentile; ${Tie} is P(margin < 0.01).`,
      `${MgnP10}↑ and ${Tie}↓ mean more cleanup headroom before interference dominates.`
    ];
    if (includeScalingCols) {
      legendLines.push(
        `${QHigh} is ${Q} measured on S02_basic_high_load (more facts). ${DeltaQ} = Q high − Q low (negative means quality drops as load increases).`
      );
      legendLines.push(`Interpret ${DeltaQ} together with ${QHigh}: a small drop is only good if ${QHigh} remains high.`);
    }
    if (bestSys && worstSys) {
      legendLines.push(`${colors.green(colors.bold("Best"))} by ${Q}: ${colors.green(colors.bold(labelForSystemId(bestSys)))}.`);
      legendLines.push(`${colors.red(colors.bold("Worst"))} by ${Q}: ${colors.red(colors.bold(labelForSystemId(worstSys)))}.`);
    }
    printLegendBlock(legendLines, colors);

    const pickMin = (key) => summary.reduce((best, r) => (Number.isFinite(r[key]) && r[key] < best[key] ? r : best), summary[0]);
    const bestSpeed = pickMin("evalMs");
    const bestBuildSpeed = pickMin("buildMs");
    if (bestSpeed?.system) console.log(colors.dim(`Fastest avg Eval: ${labelForSystemId(bestSpeed.system)} (${formatSeconds(bestSpeed.evalMs)})`));
    if (bestBuildSpeed?.system) console.log(colors.dim(`Fastest avg Build: ${labelForSystemId(bestBuildSpeed.system)} (${formatSeconds(bestBuildSpeed.buildMs)})`));

    const scaling = summary.filter((r) => Number.isFinite(r.qLow) && Number.isFinite(r.qHigh));
    if (scaling.length) {
      scaling.sort((a, b) => {
        const ah = Number.isFinite(a.qHigh) ? a.qHigh : -Infinity;
        const bh = Number.isFinite(b.qHigh) ? b.qHigh : -Infinity;
        if (bh !== ah) return bh - ah;
        const ar = Number.isFinite(a.retention) ? a.retention : -Infinity;
        const br = Number.isFinite(b.retention) ? b.retention : -Infinity;
        if (br !== ar) return br - ar;
        return (Number.isFinite(a.evalMs) ? a.evalMs : Infinity) - (Number.isFinite(b.evalMs) ? b.evalMs : Infinity);
      });

      const bestScaleSys = scaling[0]?.system ?? null;
      const worstScaleSys = scaling[scaling.length - 1]?.system ?? null;

      const bestQLow = bestIsMax(scaling, "qLow");
      const bestQHigh = bestIsMax(scaling, "qHigh");
      const bestRet = bestIsMax(scaling, "retention");
      const bestDelta = bestIsMax(scaling, "deltaQ");
      const bestMgnHigh = bestIsMax(scaling, "mgnHigh");
      const bestTieHigh = bestIsMin(scaling, "tieHigh");

      console.log("");
      console.log(colors.bold("Load scaling (S01_basic_low_load → S02_basic_high_load)"));
      const sHeaders = ["#", "System", "Q low", "Q high", "Ret%", "ΔQ", "MgnP10 high", "Tie% high"];
      const sAlign = ["right", "left", "right", "right", "right", "right", "right", "right"];
      const sRows = scaling.map((r, idx) => {
        let sysLabel = labelForSystemId(r.system);
        if (r.system === bestScaleSys) sysLabel = colors.green(colors.bold(sysLabel));
        else if (r.system === worstScaleSys) sysLabel = colors.red(colors.bold(sysLabel));
        return [
          String(idx + 1),
          sysLabel,
          styleBest(r.qLow, bestQLow, colors),
          styleBest(r.qHigh, bestQHigh, colors),
          styleBestPercent(r.retention, bestRet, colors, 1),
          styleBestSigned(r.deltaQ, bestDelta, colors, 4),
          styleBest(r.mgnHigh, bestMgnHigh, colors),
          styleBestSmall(r.tieHigh, bestTieHigh, colors, (x) => formatPercent(x, 1))
        ];
      });
      console.log(renderTable({ headers: sHeaders, rows: sRows, align: sAlign, colors }));
      const QLow = styleMetricName("Q low", colors.magenta, colors);
      const QHigh = styleMetricName("Q high", colors.magenta, colors);
      const Ret = styleMetricName("Ret%", colors.yellow, colors);
      const DeltaQ = styleMetricName("ΔQ", colors.yellow, colors);
      const MgnP10 = styleMetricName("MgnP10 high", colors.yellow, colors);
      const Tie = styleMetricName("Tie% high", colors.yellow, colors);
      printLegendBlock(
        [
          `${QHigh} measures retrieval quality under heavier load (more facts).`,
          `${Ret} = ${QHigh} / ${QLow}; higher means less degradation as facts increase. ${DeltaQ} = ${QHigh} − ${QLow}.`,
          `${Ret} is relative: interpret it together with ${QHigh}, because a high ${Ret} can still occur when both scores are low.`,
          `${MgnP10} and ${Tie} are interference proxies evaluated at high load.`
        ],
        colors
      );
    }
  } else {
    console.log(colors.gray("(no base scenarios matched)"));
  }

  if (args.out) await writeFile(args.out, JSON.stringify(allResults, null, 2));
}

try {
  await main();
} catch (err) {
  console.error(err);
  process.exitCode = 1;
}
