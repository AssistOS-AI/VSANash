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

function signToBipolar(x) {
  return x >= 0 ? 1 : -1;
}

export class XorMajorityShardedKB {
  constructor({ D, shardCount, entitySpace, relationSpace }) {
    this.D = D;
    this.shardCount = shardCount;
    this.entitySpace = entitySpace;
    this.relationSpace = relationSpace;
    this.entityNorm = entitySpace.vectorNorm;
    this.finalized = false;

    this.shards = Array.from({ length: shardCount }, () => ({
      factCount: 0,
      factCounts: new Int32Array(D),
      routerCounts: new Int32Array(D),
      factMemory: null,
      routerMemory: null
    }));
  }

  getEntityVec(id) {
    return this.entitySpace.getVector(id);
  }

  getRelationVec(id) {
    return this.relationSpace.getVector(id);
  }

  addFactToShard(fact, shardId) {
    if (this.finalized) throw new Error("Cannot add facts after finalize()");
    const shard = this.shards[shardId];
    const s = this.getEntityVec(fact.s);
    const r = this.getRelationVec(fact.r);
    const o = this.getEntityVec(fact.o);
    const w = Math.round(fact.weight ?? 1);

    const fc = shard.factCounts;
    const rc = shard.routerCounts;
    for (let i = 0; i < this.D; i++) {
      const sr = s[i] * r[i];
      rc[i] += w * sr;
      fc[i] += w * sr * o[i];
    }
    shard.factCount += 1;
  }

  finalize() {
    if (this.finalized) return;
    for (const shard of this.shards) {
      const fm = new Int8Array(this.D);
      const rm = new Int8Array(this.D);
      for (let i = 0; i < this.D; i++) {
        fm[i] = signToBipolar(shard.factCounts[i]);
        rm[i] = signToBipolar(shard.routerCounts[i]);
      }
      shard.factMemory = fm;
      shard.routerMemory = rm;
      shard.factCounts = null;
      shard.routerCounts = null;
    }
    this.finalized = true;
  }

  routeShards(sId, rId, topM = 1) {
    this.finalize();
    if (this.shardCount === 1) return [0];
    const s = this.getEntityVec(sId);
    const r = this.getRelationVec(rId);
    const best = [];
    for (let shardId = 0; shardId < this.shardCount; shardId++) {
      const rm = this.shards[shardId].routerMemory;
      let dot = 0;
      for (let i = 0; i < this.D; i++) dot += rm[i] * s[i] * r[i];
      topKInsert(best, { shardId, score: dot }, topM);
    }
    return best.map((x) => x.shardId);
  }

  retrieveSingleHopVector({ sId, rId, topM = 1 }) {
    this.finalize();
    const shardIds = this.routeShards(sId, rId, topM);
    const s = this.getEntityVec(sId);
    const r = this.getRelationVec(rId);
    const y = new Int32Array(this.D);
    for (const shardId of shardIds) {
      const fm = this.shards[shardId].factMemory;
      for (let i = 0; i < this.D; i++) y[i] += fm[i] * s[i] * r[i];
    }
    return y;
  }

  answerFromVector({ queryVec, topK = 10 }) {
    this.finalize();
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

