import { addScaledInto, createComplexVector } from "../vsa/complex.mjs";

/**
 * Router memory for storing query keys to enable shard selection.
 * Tracks which facts have been added to prevent itemCount desynchronization.
 */
export class RouterMemory {
  constructor(D) {
    this.D = D;
    this.vec = createComplexVector(D);
    this._factIds = new Set();
  }

  /**
   * Add a key vector to router memory.
   * @param {Object} keyVec - The key vector (s ⊛ r)
   * @param {string} [factId] - Optional fact identifier for tracking
   * @param {number} [weight=1] - Weight for the addition
   * @param {Object} [stats] - Optional stats object
   */
  add(keyVec, factId = null, weight = 1, stats) {
    addScaledInto(this.vec, keyVec, weight, stats);
    if (factId !== null) {
      this._factIds.add(factId);
    }
  }

  /**
   * Remove a key vector from router memory.
   * @param {Object} keyVec - The key vector (s ⊛ r)
   * @param {string} [factId] - Optional fact identifier for tracking
   * @param {number} [weight=1] - Weight for the removal
   * @param {Object} [stats] - Optional stats object
   * @returns {boolean} True if removal was tracked, false if factId wasn't found
   */
  remove(keyVec, factId = null, weight = 1, stats) {
    if (factId !== null && !this._factIds.has(factId)) {
      console.warn(`RouterMemory.remove: factId "${factId}" was not previously added`);
      return false;
    }
    addScaledInto(this.vec, keyVec, -weight, stats);
    if (factId !== null) {
      this._factIds.delete(factId);
    }
    return true;
  }

  get itemCount() {
    return this._factIds.size;
  }
}
