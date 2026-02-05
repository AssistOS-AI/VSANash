# DS007-Evaluation-Problem-Suites

## Purpose and Scope

This document defines a credible, repeatable method for comparing the sharded equilibrium-routed KB against
standard VSA/HRR/HDC baselines across a diverse set of problem types. In this context, a problem type means a
dataset generator plus a query workload plus an evaluation protocol. The generator defines the statistical
structure of facts, the workload defines which queries are asked and in what form, and the protocol defines
which metrics are computed under which corruption conditions.

The reason for separating generator, workload, and protocol is that VSA systems can appear to improve by
changing the workload (for example by making routing trivial) rather than by improving the memory and routing
mechanisms themselves. The suite is designed to avoid that failure mode by fixing everything except the
sharding and routing policy.

## Comparison Method (Controlled Ablation)

The comparison method is controlled ablation. Controlled means that all strategies share the same symbol
generator, the same vector dimension D, the same encoding and retrieval operations, the same cleanup method,
and the same query set; only the routing and sharding policy changes. Ablation means that the baseline suite
includes intermediate strategies that remove one mechanism at a time, so that improvements can be attributed
to a cause rather than to a compound change.

The minimum baseline set is a single-memory HRR system (K=1), subject-hash sharding (a deterministic locality
baseline), collision-greedy one-pass routing (uses interference information without an iterative fixed-point),
and equilibrium routing (iterative best-response with hysteresis and shard-health control). This baseline set
spans increasing algorithmic cost and increasing use of feedback, which is the core hypothesis of equilibrium
routing.

Each scenario is evaluated under at least two regimes: an uncorrupted regime and a corrupted regime.
Corruption means a controlled loss or distortion applied after training to the shard memories, to the router
memories, or to both. Corruption is mandatory because holographic robustness is a central claim: graceful
degradation is only meaningful when evaluation explicitly destroys information and measures the resulting
curve. Corruption intensity must be a parameter, not a single fixed value, because the distinguishing signal
is the shape of the degradation curve, not a single point.

## Scenario Manifest

The suite is defined as a manifest of scenarios. Each scenario has an `id`, a generator type, an evaluation
type, and a parameter block. Generator types are `topics`, `polysemy_alias`, `arity`, `skew`, and `streaming`.
Evaluation types are `single_hop` (queries of the form (s, r, ?)), `two_hop` (two successive single-hop steps
with cleanup between), and `intersection` (two independent constraints combined by vector superposition before
cleanup).

If an engineer does not recognize these terms, the intent is that `two_hop` and `intersection` are minimal
forms of reasoning-like workloads that stress noise accumulation and constraint combination. These are the
smallest workloads where sharding can matter for more than storage, while still being cheap enough to run as
part of a regular evaluation loop.

```json
[
  {
    "id": "S01_basic_low_load",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 1200,
      "cross_topic_rate": 0.02
    }
  },
  {
    "id": "S02_basic_high_load",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 6000,
      "cross_topic_rate": 0.02
    }
  },
  {
    "id": "S03_cross_topic_heavy",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 4000,
      "cross_topic_rate": 0.3
    }
  },
  {
    "id": "S04_many_topics",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 16,
      "topics": 32,
      "entities_per_topic": 32,
      "relations": 24,
      "facts": 6000,
      "cross_topic_rate": 0.05
    }
  },
  {
    "id": "S05_entity_zipf",
    "generator": "skew",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "entities": 1024,
      "relations": 16,
      "facts": 6000,
      "zipf_s": 1.1
    }
  },
  {
    "id": "S06_relation_zipf",
    "generator": "skew",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "entities": 1024,
      "relations": 64,
      "facts": 6000,
      "zipf_s": 1.2,
      "skew_target": "relation"
    }
  },
  {
    "id": "S07_one_to_many",
    "generator": "arity",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "entities": 1024,
      "relations": 8,
      "facts": 6000,
      "max_objects_per_sr": 12
    }
  },
  {
    "id": "S08_many_to_one",
    "generator": "arity",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "entities": 1024,
      "relations": 8,
      "facts": 6000,
      "max_subjects_per_ro": 12
    }
  },
  {
    "id": "S09_polysemy_alias_two_senses",
    "generator": "polysemy_alias",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 4000,
      "alias_rate": 0.05,
      "cross_topic_rate": 0.05
    }
  },
  {
    "id": "S10_two_hop_path",
    "generator": "topics",
    "eval": "two_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 5000,
      "cross_topic_rate": 0.05,
      "path_length": 2
    }
  },
  {
    "id": "S11_intersection_constraints",
    "generator": "topics",
    "eval": "intersection",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 5000,
      "cross_topic_rate": 0.05
    }
  },
  {
    "id": "S12_corrupt_time_mask",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 4000,
      "cross_topic_rate": 0.05
    },
    "corruption": { "target": "memories", "type": "time_mask", "rates": [0.1, 0.3, 0.5] }
  },
  {
    "id": "S13_corrupt_freq_drop",
    "generator": "topics",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 4000,
      "cross_topic_rate": 0.05
    },
    "corruption": { "target": "memories", "type": "freq_drop", "rates": [0.1, 0.3, 0.5] }
  },
  {
    "id": "S14_streaming_updates",
    "generator": "streaming",
    "eval": "single_hop",
    "params": {
      "D": 512,
      "K": 8,
      "topics": 8,
      "entities_per_topic": 64,
      "relations": 12,
      "facts": 6000,
      "cross_topic_rate": 0.05,
      "batches": 6
    }
  }
]
```

## Scenario Rationale and Interpretation

Scenario `S01_basic_low_load` validates that all strategies work in a regime where interference is small,
because a system that fails there is almost certainly incorrect rather than merely overloaded. Scenario
`S02_basic_high_load` increases the load-to-dimension ratio to stress interference growth, because this is the
regime where sharding is not an optimization but a necessity.

Scenario `S03_cross_topic_heavy` increases cross-topic links so that locality cues become weaker and
subject-hash becomes less aligned with interference structure. The reason is to test whether equilibrium
routing discovers shard structure beyond trivial key locality. Scenario `S04_many_topics` stresses
fragmentation and router selectivity by increasing the number of latent regions and the number of shards,
because a router that only works for a few coarse shards does not solve the scaling problem.

Scenarios `S05_entity_zipf` and `S06_relation_zipf` introduce heavy-tailed frequency distributions. A Zipf
distribution is a power-law where a small number of items are extremely frequent and most are rare. This
matters because frequent entities and relations act like high-degree hubs that create concentrated
interference and can dominate router memories; a routing method that only works under uniform sampling tends
to fail under realistic skew. The `zipf_s` parameter controls tail heaviness, and the suite intentionally
includes values close to 1 because those produce strong skew without becoming degenerate.

Scenarios `S07_one_to_many` and `S08_many_to_one` stress arity. Arity here means the number of distinct
objects per (s, r) key or the number of distinct subjects per (r, o) key. High arity forces the system to
return ranked lists rather than a single deterministic object, and it tests whether shard partitioning
improves top-k behavior and margins rather than merely top-1. The arity parameters are capped to keep the
workload interpretable and to avoid trivial failure where the true set is too large to recover under any
representation.

Scenario `S09_polysemy_alias_two_senses` tests controlled ambiguity. Polysemy aliasing means that a fraction
of latent entities are forced to share the same symbol identifier, so they have the same vector
representation even though they belong to different latent contexts. This creates an interference pattern
that is not solvable by any method that relies purely on symbol identity; the only way to perform better is
to keep conflicting contexts from superposing in the same shard and to route queries into the right context
based on (s, r) neighborhoods.

Scenario `S10_two_hop_path` tests noise accumulation across multiple retrieval steps. A two-hop query computes
an intermediate symbol by cleanup and then queries again using that intermediate as a key. Any error in the
first hop can be amplified in the second hop, and interference becomes multiplicative in effect. Sharding is
expected to help if it creates internally consistent neighborhoods that keep both hops within low-interference
regions.

Scenario `S11_intersection_constraints` tests constraint combination. Intersection here means obtaining two
independent candidate vectors (for example from (s, r1, ?) and (s, r2, ?)) and combining them by
superposition before cleanup. The combined vector gates candidates that satisfy both constraints, but only if
both vectors have sufficient margins over distractors. Sharding is expected to help by increasing margins
inside selected contexts.

Scenarios `S12_corrupt_time_mask` and `S13_corrupt_freq_drop` test holographic robustness under two
qualitatively different corruption models. Time masking removes a random fraction of time-domain dimensions.
Frequency dropping removes a random fraction of Fourier bins. Both are required because the system’s core
operations are naturally defined in the Fourier domain, so frequency-structured corruption can reveal failure
modes that uniform time masking does not.

Scenario `S14_streaming_updates` tests incremental operation and drift. Streaming means that facts arrive in
batches and the KB is updated over time, with evaluation performed after each batch. This scenario is
required because equilibrium routing and router memories can drift if updates are only ever additive; it
forces the implementation to support stable updates, reassignment, and router maintenance in an online
setting.
