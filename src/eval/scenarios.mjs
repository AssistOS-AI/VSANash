export const DEFAULT_SCENARIOS = [
  {
    id: "S01_basic_low_load",
    generator: "topics",
    eval: "single_hop",
    purpose: "Sanity check at low load; failures here usually indicate a bug rather than interference collapse.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 1200, cross_topic_rate: 0.02 }
  },
  {
    id: "S02_basic_high_load",
    generator: "topics",
    eval: "single_hop",
    purpose: "High load-to-dimension ratio; stresses interference growth where sharding becomes necessary.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 6000, cross_topic_rate: 0.02 }
  },
  {
    id: "S03_cross_topic_heavy",
    generator: "topics",
    eval: "single_hop",
    purpose: "Weak locality via many cross-topic links; tests whether routing discovers structure beyond subject hashing.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 4000, cross_topic_rate: 0.3 }
  },
  {
    id: "S04_many_topics",
    generator: "topics",
    eval: "single_hop",
    purpose: "Many latent regions and more shards; stresses router selectivity and fragmentation handling.",
    params: { D: 512, K: 16, topics: 32, entities_per_topic: 32, relations: 24, facts: 6000, cross_topic_rate: 0.05 }
  },
  {
    id: "S05_entity_zipf",
    generator: "skew",
    eval: "single_hop",
    purpose: "Heavy-tailed entity frequency (Zipf); tests hub interference and uneven load.",
    params: { D: 512, K: 8, entities: 1024, relations: 16, facts: 6000, zipf_s: 1.1 }
  },
  {
    id: "S06_relation_zipf",
    generator: "skew",
    eval: "single_hop",
    purpose: "Heavy-tailed relation frequency (Zipf); stresses relation hubs and router contamination.",
    params: { D: 512, K: 8, entities: 1024, relations: 64, facts: 6000, zipf_s: 1.2, skew_target: "relation" }
  },
  {
    id: "S07_one_to_many",
    generator: "arity",
    eval: "single_hop",
    purpose: "High arity: many objects per (s,r); tests top-k stability and set recall rather than only top-1.",
    params: { D: 512, K: 8, entities: 1024, relations: 8, facts: 6000, max_objects_per_sr: 12 }
  },
  {
    id: "S08_many_to_one",
    generator: "arity",
    eval: "single_hop",
    purpose: "Reverse arity pressure: many subjects per (r,o); creates dense neighborhoods and collision-prone keys.",
    params: { D: 512, K: 8, entities: 1024, relations: 8, facts: 6000, max_subjects_per_ro: 12 }
  },
  {
    id: "S09_polysemy_alias_two_senses",
    generator: "polysemy_alias",
    eval: "single_hop",
    purpose: "Controlled aliasing (polysemy): one symbol used in multiple contexts; tests context separation via shards.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 4000, alias_rate: 0.05, cross_topic_rate: 0.05 }
  },
  {
    id: "S10_two_hop_path",
    generator: "topics",
    eval: "two_hop",
    purpose: "Two-hop queries with cleanup between hops; stresses noise accumulation in multi-step retrieval.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 5000, cross_topic_rate: 0.05, path_length: 2 }
  },
  {
    id: "S11_intersection_constraints",
    generator: "topics",
    eval: "intersection",
    purpose: "Intersection of two constraints by vector superposition; stresses margin and constraint combination.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 5000, cross_topic_rate: 0.05 }
  },
  {
    id: "S12_corrupt_time_mask",
    generator: "topics",
    eval: "single_hop",
    purpose: "Time-domain masking after build; measures holographic degradation under random component loss.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 4000, cross_topic_rate: 0.05 },
    corruption: { target: "memories", type: "time_mask", rates: [0.1, 0.3, 0.5] }
  },
  {
    id: "S13_corrupt_freq_drop",
    generator: "topics",
    eval: "single_hop",
    purpose: "Frequency-bin dropping after build; measures robustness to structured corruption in the Fourier domain.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 4000, cross_topic_rate: 0.05 },
    corruption: { target: "memories", type: "freq_drop", rates: [0.1, 0.3, 0.5] }
  },
  {
    id: "S14_streaming_updates",
    generator: "streaming",
    eval: "single_hop",
    purpose: "Streaming updates in batches; tests stability, drift, and rebuild behavior under incremental data.",
    params: { D: 512, K: 8, topics: 8, entities_per_topic: 64, relations: 12, facts: 6000, cross_topic_rate: 0.05, batches: 6 }
  }
];
