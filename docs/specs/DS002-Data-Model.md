# DS002-Data-Model

## Purpose and Scope

This document fixes the external data model (inputs and outputs) for the vector-symbolic KB and for the
evaluation suite. The goal is to allow internal implementation changes without changing data shape or test
semantics. The data model is intentionally small and explicit, because a VSA system can appear to “work” on
one dataset format while silently failing on another due to hidden assumptions.

## Symbols and Vocabularies

A symbol is a discrete identifier with an associated vector representation. The identifier must be stable
and serializable (for example a string or an integer). The vector representation must be derived
deterministically from the identifier and a global seed. A seed is the initial state of a pseudo-random
generator, and it must be recorded because without a controlled seed there is no reproducibility and
evaluation results cannot be compared across commits.

There are two symbol domains: the entity domain and the relation domain. These domains may share the same
vector dimension D, but they must not be assumed to share the same symbol instances. This separation exists
because in many KBs entities are far more numerous than relations, which affects cleanup cost and index
design.

## Facts and Queries

A KB is a collection of facts, and a fact is an atomic statement expressed as a triple (subject, relation,
object). Subject and object are entities, and relation is a predicate. Triples are used because they are
general enough for many knowledge graphs and map directly onto HRR binding and unbinding operations.

A fact is identified by a stable `fact_id` and contains at least `s`, `r`, and `o`. To avoid ambiguity, `s`,
`r`, and `o` are symbol identifiers, not vectors. Vectors are generated at runtime from the symbol tables. A
fact may also contain optional metadata such as `weight` and `timestamp`. Weight exists because the same
assertion can be more reliable or can appear from multiple sources, and superposition naturally supports
weighted contributions.

A query is an associative retrieval request that specifies part of a fact and asks the system to complete
the rest. In this version, supported queries have the form (s, r, ?) for object retrieval. The output is a
ranked list of candidates `(symbol_id, score)` where `score` is a numeric similarity, typically cosine
similarity between the retrieved vector and the candidate symbol vector. Cosine similarity is the dot
product normalized by norms; it measures alignment and is invariant to uniform scaling.

Top-1 is not sufficient as a sole evaluation signal because real graphs contain 1-to-many relations. The
data model therefore treats a query answer as a set of correct objects, and evaluation must support top-k
and rank-based metrics.

## Serialization and Multi-Write

On disk, a KB must be representable as JSON Lines (JSONL), where each line is an independent JSON object.
JSONL is used because it supports streaming, concatenation, and incremental processing without loading the
whole dataset into memory. A minimal valid row has the shape below. Additional keys are allowed and ignored
by evaluation if they are not recognized.

```json
{"fact_id":"f000001","s":"e:paris","r":"r:capital_of","o":"e:france","weight":1.0}
```

**Implementation requirement**: The `src/kb` module MUST provide:
- `serializeToJSONL(facts, stream)` - writes facts to a writable stream in JSONL format
- `deserializeFromJSONL(stream)` - reads facts from a readable stream, yielding fact objects
- Facts MAY include an optional `timestamp` field for temporal ordering; if present, it must be an ISO 8601 string

Multi-write means that the same fact is written to more than one shard. In the data model, multi-write can
be represented by a list of destinations called `placements`, each containing a `shard_id` and a
`write_weight`. Write weights exist because writing the same fact twice with full weight doubles total load
and can damage shard health; splitting the weight is a simple way to keep a constant energy budget.

A shard assignment is a function that maps a `fact_id` to one or two destinations. In routing training mode,
the assignment is an output and must be serializable for analysis. In production mode, the assignment is
part of KB state and must be versioned together with the seed and symbol tables; otherwise a later memory
reconstruction cannot be verified.
