import crypto from "node:crypto";

import { addScaledInto, createComplexVector, mulInto } from "../vsa/complex.mjs";
import { encodeTriple } from "../vsa/hrr.mjs";
import { createCleanupStrategy } from "./cleanup.mjs";
import { Shard } from "./Shard.mjs";

function hashToUint32(text) {
  const h = crypto.createHash("sha256");
  h.update(String(text));
  const digest = h.digest();
  return digest.readUInt32LE(0);
}

export class ShardedKB {
  constructor({ D, shardCount, entitySpace, relationSpace, cleanup = { strategy: "auto" } }) {
    this.D = D;
    this.shardCount = shardCount;
    this.entitySpace = entitySpace;
    this.relationSpace = relationSpace;
    this.shards = Array.from({ length: shardCount }, () => new Shard(D));
    this.cleanup = createCleanupStrategy(entitySpace, cleanup);
  }

  getEntityVec(id) {
    return this.entitySpace.getVector(id);
  }

  getRelationVec(id) {
    return this.relationSpace.getVector(id);
  }

  makeKeyVec(sId, rId, stats) {
    const s = this.getEntityVec(sId);
    const r = this.getRelationVec(rId);
    const key = createComplexVector(this.D);
    return mulInto(key, s, r, stats);
  }

  encodeFactVec(fact, stats) {
    const s = this.getEntityVec(fact.s);
    const r = this.getRelationVec(fact.r);
    const o = this.getEntityVec(fact.o);
    return encodeTriple(s, r, o, stats);
  }

  addFactToShard(fact, shardId, stats) {
    const shard = this.shards[shardId];
    const factVec = this.encodeFactVec(fact, stats);
    const keyVec = this.makeKeyVec(fact.s, fact.r, stats);
    shard.factMemory.add(factVec, fact.fact_id, fact.weight ?? 1, stats);
    shard.routerMemory.add(keyVec, fact.fact_id, fact.weight ?? 1, stats);
    shard.factCount += 1;
  }

  removeFactFromShard(fact, shardId, stats) {
    const shard = this.shards[shardId];
    const factVec = this.encodeFactVec(fact, stats);
    const keyVec = this.makeKeyVec(fact.s, fact.r, stats);
    shard.factMemory.remove(factVec, fact.fact_id, fact.weight ?? 1, stats);
    shard.routerMemory.remove(keyVec, fact.fact_id, fact.weight ?? 1, stats);
    shard.factCount = Math.max(0, shard.factCount - 1);
  }

  /**
   * Add a fact to a shard with explicit weight (for multi-write support).
   * @param {Object} fact - The fact to add
   * @param {number} shardId - Target shard
   * @param {number} writeWeight - Weight for this placement (0-1)
   * @param {Object} [stats] - Optional stats object
   */
  addFactToShardWeighted(fact, shardId, writeWeight, stats) {
    const shard = this.shards[shardId];
    const factVec = this.encodeFactVec(fact, stats);
    const keyVec = this.makeKeyVec(fact.s, fact.r, stats);
    const effectiveWeight = (fact.weight ?? 1) * writeWeight;
    shard.factMemory.add(factVec, `${fact.fact_id}@${shardId}`, effectiveWeight, stats);
    shard.routerMemory.add(keyVec, `${fact.fact_id}@${shardId}`, effectiveWeight, stats);
    shard.factCount += writeWeight; // Fractional count for weighted facts
  }

  /**
   * Remove a fact from a shard with explicit weight (for multi-write support).
   * @param {Object} fact - The fact to remove
   * @param {number} shardId - Source shard
   * @param {number} writeWeight - Weight for this placement (0-1)
   * @param {Object} [stats] - Optional stats object
   */
  removeFactFromShardWeighted(fact, shardId, writeWeight, stats) {
    const shard = this.shards[shardId];
    const factVec = this.encodeFactVec(fact, stats);
    const keyVec = this.makeKeyVec(fact.s, fact.r, stats);
    const effectiveWeight = (fact.weight ?? 1) * writeWeight;
    shard.factMemory.remove(factVec, `${fact.fact_id}@${shardId}`, effectiveWeight, stats);
    shard.routerMemory.remove(keyVec, `${fact.fact_id}@${shardId}`, effectiveWeight, stats);
    shard.factCount = Math.max(0, shard.factCount - writeWeight);
  }

  routeShards(sId, rId, topM = 1, stats) {
    const keyVec = this.makeKeyVec(sId, rId, stats);
    const { re: kre, im: kim } = keyVec;
    const D = kre.length;
    const keyNorm = this.entitySpace.vectorNorm ?? Math.sqrt(D);

    const scored = [];
    for (let k = 0; k < this.shards.length; k++) {
      const routerVec = this.shards[k].routerMemory.vec;
      const { re: rre, im: rim } = routerVec;
      let dot = 0;
      let routerNorm2 = 0;
      for (let i = 0; i < D; i++) {
        dot += kre[i] * rre[i] + kim[i] * rim[i];
        routerNorm2 += rre[i] * rre[i] + rim[i] * rim[i];
      }
      if (stats) stats.dot += D;
      const denom = keyNorm * Math.sqrt(routerNorm2);
      const score = denom === 0 ? 0 : dot / denom;
      scored.push({ shardId: k, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topM).map((x) => x.shardId);
  }

  answerSingleHop({ sId, rId, topM = 1, topK = 10, stats }) {
    const shardIds = this.routeShards(sId, rId, topM, stats);
    const out = new Map();
    const y = createComplexVector(this.D);
    for (const shardId of shardIds) {
      const shard = this.shards[shardId];
      shard.factMemory.retrieve(y, this.getEntityVec(sId), this.getRelationVec(rId), stats);
      for (const { id, score } of this.cleanup.topK(y, topK, stats)) {
        const prev = out.get(id);
        if (prev === undefined || score > prev) out.set(id, score);
      }
    }
    return [...out.entries()]
      .map(([id, score]) => ({ id, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  retrieveSingleHopVector({ sId, rId, topM = 1, stats }) {
    const shardIds = this.routeShards(sId, rId, topM, stats);
    const ySum = createComplexVector(this.D);
    const y = createComplexVector(this.D);
    const sVec = this.getEntityVec(sId);
    const rVec = this.getRelationVec(rId);
    for (const shardId of shardIds) {
      const shard = this.shards[shardId];
      shard.factMemory.retrieve(y, sVec, rVec, stats);
      addScaledInto(ySum, y, 1, stats);
    }
    return ySum;
  }

  answerFromVector({ queryVec, topK = 10, stats }) {
    return this.cleanup.topK(queryVec, topK, stats);
  }

  static subjectHashShardId(subjectId, K) {
    return hashToUint32(subjectId) % K;
  }
}
