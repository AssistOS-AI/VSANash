/**
 * Min-heap for efficient top-k selection.
 * Maintains the k largest items seen so far.
 * The smallest of the k items is at the root for quick comparison.
 */
class MinHeap {
  constructor(k) {
    this.k = k;
    this.items = [];
  }

  insert(id, score) {
    if (this.items.length < this.k) {
      this.items.push({ id, score });
      this._bubbleUp(this.items.length - 1);
    } else if (score > this.items[0].score) {
      // New item is larger than smallest in heap - replace root
      this.items[0] = { id, score };
      this._bubbleDown(0);
    }
    // Otherwise, score <= min, so we don't add it
  }

  _bubbleUp(i) {
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.items[parent].score <= this.items[i].score) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }

  _bubbleDown(i) {
    const n = this.items.length;
    while (true) {
      let smallest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;

      if (left < n && this.items[left].score < this.items[smallest].score) {
        smallest = left;
      }
      if (right < n && this.items[right].score < this.items[smallest].score) {
        smallest = right;
      }

      if (smallest === i) break;
      [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
      i = smallest;
    }
  }

  toSortedArray() {
    // Sort descending by score
    return this.items.slice().sort((a, b) => b.score - a.score);
  }
}

/**
 * CleanupStrategy interface for finding nearest neighbors.
 * Implementations must provide a topK method.
 */

/**
 * Exact cleanup using linear scan.
 * Recommended for vocabularies |E| < 10000.
 * Complexity: O(|E| + k log k) per query.
 */
export class ExactCleanup {
  constructor(entitySpace) {
    this.entitySpace = entitySpace;
    this.type = "exact";
  }

  /**
   * Find top-k entities by cosine similarity.
   * @param {Object} queryVec - Query vector
   * @param {number} k - Number of results
   * @param {Object} [stats] - Optional stats object
   * @returns {Array<{id, score}>} Top-k results sorted by score descending
   */
  topK(queryVec, k = 1, stats) {
    return topKEntitiesByCosine(queryVec, this.entitySpace, k, stats);
  }
}

/**
 * Approximate cleanup using Locality Sensitive Hashing (LSH).
 * Recommended for vocabularies |E| >= 10000.
 * Trade-off: faster queries but may miss some neighbors.
 */
export class LSHCleanup {
  /**
   * @param {Object} entitySpace - Entity space with ids and vectors
   * @param {Object} options - LSH options
   * @param {number} [options.numTables=10] - Number of hash tables
   * @param {number} [options.numHashes=8] - Number of hash functions per table
   * @param {number} [options.seed=42] - Random seed for reproducibility
   */
  constructor(entitySpace, options = {}) {
    this.entitySpace = entitySpace;
    this.type = "lsh";

    const { numTables = 10, numHashes = 8, seed = 42 } = options;
    this.numTables = numTables;
    this.numHashes = numHashes;

    // Generate random hyperplanes for each hash function
    const D = entitySpace.vectors[0]?.re?.length || 256;
    this.hyperplanes = this._generateHyperplanes(D, numTables * numHashes, seed);

    // Build hash tables
    this.tables = this._buildTables();
  }

  _generateHyperplanes(D, count, seed) {
    // Simple seeded random for reproducibility
    let s = seed;
    const random = () => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return (s / 0x7fffffff) * 2 - 1;
    };

    const planes = [];
    for (let i = 0; i < count; i++) {
      const plane = { re: new Float64Array(D), im: new Float64Array(D) };
      for (let j = 0; j < D; j++) {
        plane.re[j] = random();
        plane.im[j] = random();
      }
      planes.push(plane);
    }
    return planes;
  }

  _hashVector(vec, tableIdx) {
    let hash = 0;
    const baseIdx = tableIdx * this.numHashes;
    for (let h = 0; h < this.numHashes; h++) {
      const plane = this.hyperplanes[baseIdx + h];
      let dot = 0;
      for (let i = 0; i < vec.re.length; i++) {
        dot += vec.re[i] * plane.re[i] + vec.im[i] * plane.im[i];
      }
      if (dot >= 0) hash |= (1 << h);
    }
    return hash;
  }

  _buildTables() {
    const tables = [];
    for (let t = 0; t < this.numTables; t++) {
      const table = new Map();
      for (let i = 0; i < this.entitySpace.ids.length; i++) {
        const vec = this.entitySpace.vectors[i];
        const hash = this._hashVector(vec, t);
        if (!table.has(hash)) table.set(hash, []);
        table.get(hash).push(i);
      }
      tables.push(table);
    }
    return tables;
  }

  /**
   * Find top-k entities by cosine similarity using LSH.
   * @param {Object} queryVec - Query vector
   * @param {number} k - Number of results
   * @param {Object} [stats] - Optional stats object
   * @returns {Array<{id, score}>} Top-k results sorted by score descending
   */
  topK(queryVec, k = 1, stats) {
    const { re: qre, im: qim } = queryVec;
    const D = qre.length;

    // Compute query norm
    let queryNorm2 = 0;
    for (let i = 0; i < D; i++) queryNorm2 += qre[i] * qre[i] + qim[i] * qim[i];
    if (stats) stats.dot += D;
    if (queryNorm2 === 0) return [];

    const denom = Math.sqrt(queryNorm2) * (this.entitySpace.vectorNorm ?? Math.sqrt(D));

    // Gather candidate indices from all tables
    const candidateSet = new Set();
    for (let t = 0; t < this.numTables; t++) {
      const hash = this._hashVector(queryVec, t);
      const bucket = this.tables[t].get(hash);
      if (bucket) {
        for (const idx of bucket) candidateSet.add(idx);
      }
    }

    // If too few candidates, fall back to more candidates or exact
    if (candidateSet.size < k) {
      // Expand to nearby buckets (hamming distance 1)
      for (let t = 0; t < this.numTables; t++) {
        const hash = this._hashVector(queryVec, t);
        for (let bit = 0; bit < this.numHashes; bit++) {
          const neighbor = hash ^ (1 << bit);
          const bucket = this.tables[t].get(neighbor);
          if (bucket) {
            for (const idx of bucket) candidateSet.add(idx);
          }
        }
      }
    }

    // Score candidates
    const heap = new MinHeap(k);
    for (const idx of candidateSet) {
      const id = this.entitySpace.ids[idx];
      const vec = this.entitySpace.vectors[idx];
      const { re: vre, im: vim } = vec;
      let dot = 0;
      for (let j = 0; j < D; j++) dot += qre[j] * vre[j] + qim[j] * vim[j];
      if (stats) stats.dot += D;
      const score = dot / denom;
      heap.insert(id, score);
    }

    return heap.toSortedArray();
  }
}

/**
 * Factory function to create appropriate cleanup strategy based on vocabulary size.
 * @param {Object} entitySpace - Entity space with ids and vectors
 * @param {Object} [options] - Options
 * @param {string} [options.strategy="auto"] - "exact", "lsh", or "auto"
 * @param {number} [options.threshold=10000] - Vocabulary size threshold for auto mode
 * @returns {ExactCleanup|LSHCleanup} Cleanup strategy instance
 */
export function createCleanupStrategy(entitySpace, options = {}) {
  const { strategy = "auto", threshold = 10000, ...lshOptions } = options;

  if (strategy === "exact") {
    return new ExactCleanup(entitySpace);
  }
  if (strategy === "lsh") {
    return new LSHCleanup(entitySpace, lshOptions);
  }
  // Auto: use LSH for large vocabularies
  if (entitySpace.ids.length >= threshold) {
    return new LSHCleanup(entitySpace, lshOptions);
  }
  return new ExactCleanup(entitySpace);
}

/**
 * Finds top-k entities by cosine similarity to query vector.
 * Uses min-heap for O(n + k log k) complexity instead of O(n * k * log k).
 */
export function topKEntitiesByCosine(queryVec, entitySpace, k = 1, stats) {
  if (!Number.isInteger(k) || k < 1) throw new Error(`k must be an integer >= 1, got ${k}`);

  const { re: qre, im: qim } = queryVec;
  const D = qre.length;
  let queryNorm2 = 0;
  for (let i = 0; i < D; i++) queryNorm2 += qre[i] * qre[i] + qim[i] * qim[i];
  if (stats) stats.dot += D;

  if (queryNorm2 === 0) return [];
  const denom = Math.sqrt(queryNorm2) * (entitySpace.vectorNorm ?? Math.sqrt(D));

  const heap = new MinHeap(k);

  for (let i = 0; i < entitySpace.ids.length; i++) {
    const id = entitySpace.ids[i];
    const vec = entitySpace.vectors[i];
    const { re: vre, im: vim } = vec;
    let dot = 0;
    for (let j = 0; j < D; j++) dot += qre[j] * vre[j] + qim[j] * vim[j];
    if (stats) stats.dot += D;
    const score = dot / denom;
    heap.insert(id, score);
  }

  return heap.toSortedArray();
}
