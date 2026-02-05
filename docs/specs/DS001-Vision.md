# DS001-Vision

## Purpose and Scope

This project defines a sharded, holographic knowledge base (KB) implemented with vector-symbolic primitives.
Vector-symbolic means that entities and relations are not stored as discrete table rows, but as fixed-length
vectors that can be composed with algebraic operations. Holographic means that many facts are stored by
superposition (vector addition) inside the same memory vector, and each fact’s information is distributed
across all vector components.

The goal is engineering-pragmatic: preserve reliable associative retrieval under high load and under partial
corruption, without relying on a manually designed ontology. The DS0xx series fixes terms, interfaces, and
test criteria so that an implementation in `src` and a test suite in `tests` can be built incrementally.

## Core Concepts

Interference is noise caused by superposition: when many unrelated items share the same memory vector,
unbinding a query key produces a mixture of the desired signal and many unrelated remnants. Cleanup is the
step that maps a noisy retrieved vector back to the nearest known symbol (for example the nearest entity
vector), producing a discrete answer. Why cleanup is critical is that once the similarity distribution
between the retrieved candidate and the whole symbol vocabulary becomes nearly flat due to interference,
the nearest neighbor becomes effectively random and the system stops being useful.

Holography is real but conditional. If a fraction of vector components is lost, every stored fact becomes
noisier, but no single fact disappears abruptly. This graceful degradation only holds while interference is
below a threshold that still allows cleanup to separate signal from noise.

## Design Principle

Sharding is the primary structural mechanism for controlling interference. A shard is a separate memory of
the same vector dimension that stores a subset of facts. If all facts are superposed into a single memory,
interference grows with load and a practical collapse threshold is unavoidable. If facts are split across K
shards, the per-shard load decreases and the collapse threshold moves.

Hash-based sharding alone is not sufficient. An arbitrary partition can concentrate interference precisely
in the most used regions, and at query time the system still needs routing to a small number of shards;
otherwise the gain is lost by scanning all shards. This project therefore pairs sharding with a VSA-native
query router (a holographic router memory) and with an assignment algorithm that considers interference.

## Success Criteria

The project’s success criterion is comparative and falsifiable. Under the same HRR primitives and the same
dimensional budget D, equilibrium-routed sharding must produce better degradation curves than standard
baselines (a single memory and subject-hash sharding), both in the uncorrupted regime and under controlled
memory corruption (time-domain masking or Fourier-domain component loss).

The system must support three task classes built from the same operations: storing and retrieving facts of
the form (subject, relation, object), routing a query to a small number of shards, and lightweight reasoning
based on multi-step retrieval and constraint intersection, where sharding is expected to reduce noise
accumulation by restricting context.
