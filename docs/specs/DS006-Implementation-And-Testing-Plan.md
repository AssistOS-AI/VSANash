# DS006-Implementation-And-Testing-Plan

## Purpose and Scope

This document describes an implementation plan in `src` and a testing plan in `tests` that are sufficient to
demonstrate, comparatively, the advantage of equilibrium-routed sharding over a standard VSA/HDC/HRR
implementation (a single memory or simple routing). A plan is a sequence of verifiable deliverables that
reduce technical risk by isolating dependencies: mathematical primitives come first, then memory, then
routing, and evaluation only after determinism and local correctness exist.

## Implementation Plan

The `src` implementation should be organized by responsibility rather than by “features”, because in VSA every
numerical change propagates broadly. A VSA/HRR primitives module must exist independently from the KB module
so tests can validate operations without constructing shards or datasets. A KB module must define what a
fact, a memory, a shard, and a cleanup interface are, so that sharding algorithms can be injected as
strategies rather than being entangled with storage code.

Stage 1 implements the primitives from DS003 in a deterministic way. In `src/vsa` there must be a
deterministic symbol generator from `(symbol_id, seed)`, a binding and unbinding API that operates in the
Fourier domain (or an equivalent numerically stable alternative), a superposition API, and a cosine
similarity API. Deterministic means that for the same parameters and on the same platform, the binary results
are identical. This requirement exists because without determinism you cannot detect a regression, and a
regression means a behavior degradation relative to a reference (for example a previous version).

Stage 2 implements memory and cleanup. In `src/kb` there must be a memory structure that supports write and
retrieve operations returning a vector y. Cleanup must be an interface rather than a single algorithm, with
an exact implementation for small tests and an approximate implementation for large evaluations. Approximate
cleanup is acceptable only if it preserves ranking in a stable way. This matters because a cleanup method
dominated by index errors can hide or falsify the effects of sharding.

Stage 3 implements shards and query-time routing. A shard contains a fact memory `M_k` and a router memory
`R_k`. A sharded KB contains a list of shards and a routing policy that selects top-m shards based on
similarity between the query key and `R_k`. m must be configurable, and a mode “m=K” must exist for validation
and debugging only. This mode is required because it separates router errors (the relevant shard was not
selected) from memory errors (the shard was selected but retrieval failed).

Stage 4 implements assignment strategies and the equilibrium algorithm. In `src/sharding` there must be at
least four strategies: no sharding (K=1), subject-hash sharding, an interference-aware one-pass heuristic
(collision-greedy), and equilibrium routing as described in DS004 with hysteresis ε and a shard probe set for
health. Collision-greedy means assigning each fact once to the shard that maximizes an immediate
interference-aware score, without revisiting earlier assignments. This baseline is required because it
separates “uses interference information at all” from “uses an equilibrium feedback loop”, and it is
typically far cheaper than iterative best-response.

Stage 5 implements co-optimized multi-write as an extension rather than as the default. Each fact may have
two destinations and two weights summing to 1. The move-evaluation rule must treat the destination pair as a
single local decision, and query-time routing must include an explicit mode that searches in the two
associated shards. This mode is important because if the system searches all shards to recover a multi-write
fact, multi-write becomes an excuse for full scanning and hides the routing problem.

**Implementation requirement for memory tracking**: The `HrrMemory` and `RouterMemory` classes MUST track
which facts have been added to prevent desynchronization:
- `add(encodedVec, factId, weight)` - tracks factId in an internal Set
- `remove(encodedVec, factId, weight)` - validates factId exists before removal, warns if not found
- `itemCount` property MUST reflect the actual number of tracked facts, not a counter that can drift

## Testing Plan

Testing in `tests` is split into unit testing and end-to-end evaluation. Unit testing means validating a
module in isolation with small inputs and precise properties. Unit tests are necessary because VSA is
sensitive to implementation errors that may not show up immediately in aggregate metrics; a single sign error
in unbinding can appear to work on a tiny dataset and then fail completely in evaluation.

In `tests/unit` there must be tests for approximate binding/unbinding invertibility, unitary key norm
invariance, cosine similarity stability, and determinism of symbol generation under a fixed seed. These tests
should be small and fast, because they are intended to catch correctness failures early.

**Mandatory unit tests** (files in `tests/unit/`):
1. `hrr.test.mjs` - binding/unbinding invertibility ✓
2. `symbols.test.mjs` - determinism and unit-magnitude ✓
3. `cosine.test.mjs` - cosine similarity stability under perturbations, identity case
4. `norm.test.mjs` - norm invariance through binding (product of two unitary vectors is unitary)
5. `superposition.test.mjs` - superposition preserves individual signals under cleanup at low load

Evaluation in `tests/eval` must explicitly demonstrate the system’s advantage over baselines. A standard
VSA/HDC/HRR baseline means the same representation and operations, but using a single superposed memory or
hash-based sharding without interference optimization. Everything else must be held constant, otherwise the
gain cannot be attributed to sharding and the comparison becomes invalid.

The eval suite must include problem types that stress both storage and reasoning-like operations, including
synthetic topic-structured graphs, controlled polysemy, heavy-tailed skew, arity stress, corruption curves,
and short multi-hop workloads, as defined in DS007.

## Minimal “Done” Criteria

A minimal done criterion for early implementation is the existence of an evaluation run that, on a small
configuration, reproduces the expected qualitative ordering of strategies: single-memory is the most fragile
under load and corruption, subject-hash is a strong but suboptimal baseline, and equilibrium routing is more
robust in both accuracy and degradation curves. Qualitative ordering is acceptable initially because small
dimensions and numeric variability can make absolute values volatile, while the relative ordering across
strategies is a strong signal that the design is correct.
