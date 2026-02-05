# DS004-Sharding-And-Routing

## Purpose and Scope

This document specifies sharding, query-time routing, and the automatic discovery algorithm for shard
assignments. A shard is a holographic memory instance `M_k` that contains a superposition of facts and can be
queried independently. If there are K shards, the KB state is `{M_0, ..., M_{K-1}}` plus any auxiliary routing
structures.

Why shards are independent is that interference is local to a memory. Splitting into shards is the direct way
to reduce noise without changing the HRR primitives. Sharding only helps if query-time routing can avoid
scanning all shards; otherwise interference gains are canceled by cost.

## Query-Time Routing

The project uses a per-shard router memory `R_k`, which is a superposition of query keys associated with facts
in the shard. For object retrieval queries of the form (s, r, ?), the query key is `q = s ⊛ r`. At query time,
candidate shards are selected by similarity between q and `R_k`, and the system queries only the top-m shards.

`R_k` must be updated with both additions and removals. When a fact is written into shard k, its key is added
to `R_k`, and when a fact is removed from shard k (because it is reassigned), the same key is removed by
adding it with a negative weight. Explicit removal matters because otherwise `R_k` drifts toward a historical
mixture that no longer matches current shard contents, which reduces shard hit-rate and defeats routing.

The same add-and-remove rule applies to the shard fact memory `M_k` itself because it is a linear
superposition. A reassignment from shard i to shard j must subtract the encoded fact from `M_i` and add it to
`M_j`, and it must subtract the query key from `R_i` and add it to `R_j`. This matters because equilibrium
routing depends on measuring the effect of placements on interference; if move operations do not actually
change the stored memories, the dynamic optimizes a stale system.

## Assignment and Equilibrium Routing

An assignment is a function `A(f) -> {k}` or `A(f) -> {k1,k2}` for multi-write, and the implementation must
treat it as explicit state. By default, each fact has a single destination.

Shard discovery is an iterative process that moves facts to maximize a local score. Best-response means that
for a fact f we evaluate its score if it were written to each of a set of candidate shards and choose the
shard that maximizes the score given the current shard state. An equilibrium means that after some passes
there are no moves that improve the score by more than a threshold ε. ε exists because scores are noisy
estimates and tiny improvements tend to create oscillations.

The local score must include at least two components: own retrievability and shard health. Own retrievability
for a fact (s, r, o) in shard k is defined as the similarity between `o` and `retrieve(M_k, s, r)`, where
`retrieve` is HRR unbinding. This component represents the real optimization target because correct discrete
recovery under cleanup depends on the retrieved vector being closer to the true object than to distractors.

Shard health is a penalty that prevents optimizing one fact at the expense of others. An implementable
definition is the mean score of a small set of probe facts from the shard, recomputed periodically. Probes
are used because evaluating all facts at every move is too expensive, while probes are sufficient to avoid
shards that systematically degrade.

**Implementation requirement**: The equilibrium algorithm MUST implement probe-based health evaluation:
- Each shard maintains a probe set of size `probeCount` (default: 10-20 facts)
- Probe sets are refreshed every `probeRefreshInterval` moves (default: every pass)
- Shard health = mean retrievability score across probe facts
- The scoring function MUST include: `score = ownRetrievability - loadPenalty * factCount - healthPenalty * (1 - shardHealth)`

**Critical scoring consistency requirement**: When evaluating whether to move a fact from shard A to shard B,
the scoring MUST be symmetric:
- Score in current shard A: evaluate WITH the fact's own contribution (signal already present)
- Score in candidate shard B: evaluate WITH the fact's contribution added (simulate the move)
This ensures fair comparison; evaluating A without the signal while evaluating B with it creates asymmetric bias.

To avoid oscillations, the algorithm must include hysteresis. Hysteresis means that a move is accepted only
if the score improvement exceeds ε and if the source shard does not drop below a health threshold. This is
required because in a noisy system with approximate scoring, a policy of “move if better by 0.0001” produces
move cycles that waste time and reduce stability.

## Feasibility and Multi-Write

For feasibility at realistic vocabulary sizes, the move-evaluation loop should avoid full cleanup across the
entire entity set. In the inner loop it is sufficient to score a candidate shard by direct similarity
`sim(y, o)` without running nearest-neighbor cleanup. Full cleanup should be reserved for periodic validation,
for probe evaluation, and for the final evaluation protocol in DS005, because exact cleanup scales with |E|
for a linear scan.

The implementation must also support filtered candidate sets for best-response moves. A practical mechanism
is to use the same router memories to propose candidates: compute the fact key `q = s ⊛ r`, select the top-c
shards under similarity to `R_k`, and evaluate move score only for those shards. This is acceptable because
equilibrium routing is only useful if query-time routing is also selective; constraining the move search
space to shards that the router can reach keeps training and inference aligned while reducing cost.

Multi-write routing must be treated as a two-slot decision problem. Each fact has two destinations `(k1, k2)`
and a write rule with weights `(w1, w2)` satisfying `w1 + w2 = 1`. The local score must evaluate the
contribution of the two destinations jointly, and at query time the system must search in both associated
shards rather than globally. Joint evaluation is required because redundancy helps only if the two placements
are compatible with shard health; otherwise the second slot becomes a noise injection vector that harms other
facts.

If the project needs a stronger convergence story, the local score should be designed as an approximation of
a global potential function. A potential function is a single global scalar that increases whenever any fact
improves its score via a unilateral move, which implies that best-response converges because the potential
cannot increase without bound. This property is not mandated because it is hard to achieve exactly with
probe-based approximations, but designs that approximate a potential reduce the risk of chaotic behavior and
make debugging easier.
