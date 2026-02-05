# Antigravity Review Backlog — VSANash

**Date**: 2026-02-05 (updated)  
**Reviewer**: Antigravity AI  
**Scope**: DS001–DS007, `src/`, `tests/`

This file tracks only the remaining review items. Anything already fixed in the codebase is
intentionally omitted to keep this document actionable.

## 1. Definitions used here

Margin is defined as `best(correct) − best(distractor)` where “best” refers to the highest cosine
similarity score among the correct answers and, respectively, the highest-scoring wrong candidate. A
high margin means cleanup has more headroom before interference causes the nearest neighbor to flip.

Interference is the retrieval noise induced by superposition: unrelated facts contribute residual
energy that survives unbinding and competes with the target signal during cleanup.

## 2. Open items

### 2.1 CSV export for aggregates (`tests/eval/runEval.mjs`)

Why: The terminal UI is good for interactive work, but long-running comparative experiments need
stable artifacts that can be diffed, plotted, and tracked across parameter sweeps.

What: Add a `--csv path.csv` flag that writes one row per result row (scenario × system × condition),
plus one row per “overall summary” entry. Include enough configuration columns to make the CSV
self-describing (scenario id, backend, strategy, D, K, corruption tag, batch, topM, topK, fast/full).

Decision: Not implemented yet because JSON output via `--out` already exists and is currently enough
for interactive tuning.

### 2.2 Per-query export for debugging (`tests/eval/workerStrategy.mjs`, `tests/eval/runEval.mjs`)

Why: Aggregates hide failure modes. When a strategy collapses, per-query traces are the fastest way
to verify whether the failure is due to routing errors, cleanup ambiguity, or multi-hop noise
accumulation.

What: Add a `--per-query path.jsonl` flag that records query-level outcomes as JSONL (one line per
query) to avoid unbounded memory usage. Each record should include the scenario id, system id, query
type, the answer set, top-k predicted ids, and the margin decomposition (`bestAnswer`, `bestWrong`,
`margin`).

Decision: Not implemented yet to keep the default eval runtime and output size small.

### 2.3 Extended scaling scenarios (`src/eval/scenarios.mjs`)

Why: The default scenario set is designed for fast comparative iteration. It does not fully test the
trade-offs of very large vocabularies or of changing vector dimension `D`.

What: Add an “extended” scenario list that is opt-in (not part of the default run) so `npm run eval`
remains responsive. Suggested additions are a large-vocabulary scenario (|E| > 10k) and several `D`
variants (e.g. 256/512/1024) for at least one low-load and one high-load configuration.

Decision: Not implemented yet to avoid turning the default eval into a multi-minute benchmark.

## 3. Suggested order of work

First implement CSV export, because it improves reproducibility without changing evaluation logic.
Second implement per-query JSONL, because it improves debuggability when a strategy fails. Third add
extended scenarios behind an explicit flag, because they are useful but expensive by design.
