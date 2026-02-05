import crypto from "node:crypto";

function hashToUint32(text) {
  const h = crypto.createHash("sha256");
  h.update(String(text));
  const digest = h.digest();
  return digest.readUInt32LE(0);
}

function topKInsert(best, cand, k) {
  if (best.length < k) {
    best.push(cand);
    best.sort((a, b) => b.score - a.score);
    return;
  }
  if (cand.score <= best[best.length - 1].score) return;
  best[best.length - 1] = cand;
  best.sort((a, b) => b.score - a.score);
}

export class BipolarShardedKB {
  constructor({ D, shardCount, entitySpace, relationSpace }) {
    this.D = D;
    this.shardCount = shardCount;
    this.entitySpace = entitySpace;
    this.relationSpace = relationSpace;
    this.shards = Array.from({ length: shardCount }, () => ({
      factMemory: new Float32Array(D),
      routerMemory: new Float32Array(D),
      factCount: 0
    }));
    this.entityNorm = entitySpace.vectorNorm;
  }

  getEntityVec(id) {
    return this.entitySpace.getVector(id);
  }

  getRelationVec(id) {
    return this.relationSpace.getVector(id);
  }

  addFactToShard(fact, shardId) {
    const shard = this.shards[shardId];
    const s = this.getEntityVec(fact.s);
    const r = this.getRelationVec(fact.r);
    const o = this.getEntityVec(fact.o);
    const w = fact.weight ?? 1;
    const fm = shard.factMemory;
    const rm = shard.routerMemory;
    for (let i = 0; i < this.D; i++) {
      const sr = s[i] * r[i];
      fm[i] += w * sr * o[i];
      rm[i] += w * sr;
    }
    shard.factCount += 1;
  }

  removeFactFromShard(fact, shardId) {
    const shard = this.shards[shardId];
    const s = this.getEntityVec(fact.s);
    const r = this.getRelationVec(fact.r);
    const o = this.getEntityVec(fact.o);
    const w = fact.weight ?? 1;
    const fm = shard.factMemory;
    const rm = shard.routerMemory;
    for (let i = 0; i < this.D; i++) {
      const sr = s[i] * r[i];
      fm[i] -= w * sr * o[i];
      rm[i] -= w * sr;
    }
    shard.factCount -= 1;
  }

  routeShards(sId, rId, topM = 1) {
    if (this.shardCount === 1) return [0];
    const s = this.getEntityVec(sId);
    const r = this.getRelationVec(rId);
    const best = [];
    for (let shardId = 0; shardId < this.shardCount; shardId++) {
      const rm = this.shards[shardId].routerMemory;
      let dot = 0;
      let norm2 = 0;
      for (let i = 0; i < this.D; i++) {
        const v = rm[i];
        dot += v * s[i] * r[i];
        norm2 += v * v;
      }
      const score = norm2 > 0 ? dot / Math.sqrt(norm2) : -Infinity;
      topKInsert(best, { shardId, score }, topM);
    }
    return best.map((x) => x.shardId);
  }

  retrieveSingleHopVector({ sId, rId, topM = 1 }) {
    const shardIds = this.routeShards(sId, rId, topM);
    const s = this.getEntityVec(sId);
    const r = this.getRelationVec(rId);
    const y = new Float64Array(this.D);
    for (const shardId of shardIds) {
      const fm = this.shards[shardId].factMemory;
      for (let i = 0; i < this.D; i++) y[i] += fm[i] * s[i] * r[i];
    }
    return y;
  }

  answerFromVector({ queryVec, topK = 10 }) {
    let qNorm2 = 0;
    for (let i = 0; i < this.D; i++) qNorm2 += queryVec[i] * queryVec[i];
    const qNorm = Math.sqrt(qNorm2);
    if (qNorm === 0) return [];

    const denom = qNorm * this.entityNorm;
    const best = [];
    for (const { id, vec } of this.entitySpace.entries()) {
      let dot = 0;
      for (let i = 0; i < this.D; i++) dot += queryVec[i] * vec[i];
      topKInsert(best, { id, score: dot / denom }, topK);
    }
    return best;
  }

  answerSingleHop({ sId, rId, topM = 1, topK = 10 }) {
    const y = this.retrieveSingleHopVector({ sId, rId, topM });
    return this.answerFromVector({ queryVec: y, topK });
  }

  static subjectHashShardId(subjectId, K) {
    return hashToUint32(subjectId) % K;
  }
}

