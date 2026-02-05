# DS005-Evaluation-And-Metrics

## Purpose and Scope

This document defines what “works well” means and how it is measured. Evaluation is part of the
specification because VSA/HRR systems are approximate; without fixed metrics and baselines it is easy to
obtain apparently good results through favorable settings or through confusion between effects. The
evaluation must be deterministic for a given configuration, and its outputs must be complete enough to
reproduce plots and comparisons.

## Metrics

The primary evaluation unit is the query (s, r, ?) and its ranked candidate list. Mandatory metrics are
top-1 accuracy, recall@k, and MRR. Top-1 accuracy is the fraction of queries where the first candidate is
correct. Recall@k is the fraction of queries where a correct object appears within the top k candidates.
Recall@k exists because for 1-to-many relations top-1 can be unstable, while recall@k reveals whether correct
objects remain in the retrieval neighborhood. MRR (mean reciprocal rank) is the mean of `1/rank` for the
first correct object; it strongly penalizes cases where correct objects fall far down the list.

Evaluation must also report similarity margins. Similarity between the retrieved vector y and the target
vector o is a signal proxy, and similarity between y and the best distractor (the closest incorrect symbol)
is a noise proxy. The difference between the two is a margin that explains why cleanup succeeds or fails.
Margin matters because a small margin can cause top-1 flips under small corruptions or numeric variation, and
margin is more informative than raw accuracy.

**Implementation requirement**: The `tests/eval/metrics.mjs` module MUST export a `computeMargin()` function:
```javascript
computeMargin(queryVec, targetId, entitySpace, stats) -> {
  signalSim: number,    // similarity to correct answer
  noiseSim: number,     // similarity to best distractor
  margin: number        // signalSim - noiseSim
}
```
Aggregate metrics MUST include `meanMargin`, `minMargin`, and `marginStdDev`.

For sharding, evaluation must include routing quality. A mandatory routing metric is shard hit-rate, meaning
the fraction of queries for which the correct shard is included in the router’s top-m selected shards. This
metric matters because a KB may have healthy shard memories, but if the router fails to select relevant
shards, results will be poor regardless of memory quality.

Cost must be reported as operation counts, not wall-clock time. The minimum cost report is the number of
binding and unbinding operations and the number of similarity comparisons performed per query. Operation
counts are comparable across runs, while time depends on hardware and runtime conditions.

## Baselines and Problem Families

Problem sets in `tests/eval` must cover at least three behavior types. The first is fact retrieval on a
synthetic KB with latent topic structure, where most facts are within-topic and a controlled fraction are
cross-topic. This provides a latent label that allows shard quality measurement without imposing an explicit
ontology. The second is a controlled polysemy test, where the same surface symbol appears in two senses via
different fact neighborhoods. The third is a lightweight multi-hop reasoning test, where the answer requires
two successive retrievals and an intersection of constraints. These are the smallest problem types that
stress noise accumulation and constraint combination, which is where sharding should matter if it supports
more than storage.

Mandatory baselines are a single memory (no sharding), subject-hash sharding (a simple locality baseline), an
interference-aware one-pass heuristic (for example collision-greedy), and equilibrium routing. For multi-write,
mandatory baselines are a naive second-shard choice and a co-optimized two-slot equilibrium choice. Multiple
baselines are required because improvements must be attributed to the correct cause (sharding itself, routing,
or the equilibrium dynamic); otherwise the result is not informative.

Evaluation must also include representation-family baselines because different VSA/HDC variants trade accuracy,
speed, and memory differently even before sharding is considered. In this repository a “system” is defined as a
pair of (representation backend, routing/placement strategy) evaluated on the same datasets and queries. The
minimum system list is: `VSA-HRR-Single`, `VSA-HRR-SubjectHash`, `VSA-HRR-Greedy`, and `VSA-Nash` (equilibrium).
To compare against common HDC-style variants, the minimum additional systems are `VSA-MAP-Single`,
`VSA-MAP-SubjectHash`, `VSA-XOR-Majority-Single`, and `VSA-XOR-Majority-SubjectHash`.

Here HRR means holographic reduced representations with unitary complex keys and binding via elementwise complex
multiplication. MAP means bipolar hypervectors with binding via elementwise multiplication and superposition via
addition, with cosine-like similarity for cleanup. XOR-majority means binary-style binding (XOR, equivalent to
bipolar multiplication) and bundling via majority-sign, which reduces memory but can lose amplitude information.
These families are included because they are widely used and because they expose different failure modes under
interference and corruption.

All problem sets must be run in two regimes: uncorrupted and corrupted. Corruption may be applied to shard
memories, to router memories, to symbol vectors, or to combinations, but the target must be specified
explicitly. Corruption intensity must be parametric and results must be reported as degradation curves,
because a holographic system is characterized by gradual degradation rather than a single success point.

## Reporting and Reproducibility

Evaluation configurations must explicitly include D, K, m (the number of queried shards), the number of facts
N, vocabulary sizes |E| and |R|, the seed, and any equilibrium algorithm parameters (ε, maximum iterations,
probe set size). Here |E| means the number of entity symbols and |R| means the number of relation symbols.
This completeness is required because VSA performance depends strongly on the load-to-dimension ratio, and
without explicit parameters results cannot be interpreted correctly.

Evaluation output must include machine-readable files and human-readable summaries. Machine-readable means a
format that programs can parse directly without human interpretation. A recommended output is JSON for
per-query results and CSV for per-configuration aggregates, plus a short text summary that includes the full
parameter block and headline metrics.

**Implementation requirement**: The evaluation runner MUST support:
- `--out results.json` - aggregated results per configuration (existing)
- `--csv results.csv` - per-configuration aggregates in CSV format
- `--per-query per-query.json` - detailed per-query results including margins and scores
- Cost metrics (bindings, unbindings, similarity comparisons) MUST be included in output
