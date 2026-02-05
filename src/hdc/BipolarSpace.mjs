import { makeBipolarSymbol } from "./bipolarSymbols.mjs";

export class BipolarSpace {
  constructor({ seed, D, ids }) {
    if (!Array.isArray(ids)) throw new Error("ids must be an array");
    this.seed = seed;
    this.D = D;
    this.vectorNorm2 = D;
    this.vectorNorm = Math.sqrt(D);
    this.ids = ids.slice();
    this.idToIndex = new Map();
    this.vectors = new Array(this.ids.length);
    for (let i = 0; i < this.ids.length; i++) {
      const id = this.ids[i];
      if (this.idToIndex.has(id)) throw new Error(`Duplicate symbol id: ${id}`);
      this.idToIndex.set(id, i);
      this.vectors[i] = makeBipolarSymbol({ seed: this.seed, id, D: this.D });
    }
  }

  get size() {
    return this.ids.length;
  }

  has(id) {
    return this.idToIndex.has(id);
  }

  getVector(id) {
    const idx = this.idToIndex.get(id);
    if (idx === undefined) throw new Error(`Unknown symbol id: ${id}`);
    return this.vectors[idx];
  }

  entries() {
    return this.ids.map((id, i) => ({ id, vec: this.vectors[i] }));
  }
}

