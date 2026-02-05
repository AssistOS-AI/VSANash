import { addScaledInto, createComplexVector, mulConj2Into } from "../vsa/complex.mjs";

/**
 * Holographic Reduced Representation memory for storing superposed facts.
 * Tracks which facts have been added to prevent itemCount desynchronization.
 */
export class HrrMemory {
  constructor(D) {
    this.D = D;
    this.vec = createComplexVector(D);
    this._factIds = new Set();
  }

  /**
   * Add an encoded fact vector to memory.
   * @param {Object} encodedVec - The encoded fact vector
   * @param {string} [factId] - Optional fact identifier for tracking
   * @param {number} [weight=1] - Weight for the addition
   * @param {Object} [stats] - Optional stats object
   */
  add(encodedVec, factId = null, weight = 1, stats) {
    addScaledInto(this.vec, encodedVec, weight, stats);
    if (factId !== null) {
      this._factIds.add(factId);
    }
  }

  /**
   * Remove an encoded fact vector from memory.
   * @param {Object} encodedVec - The encoded fact vector
   * @param {string} [factId] - Optional fact identifier for tracking
   * @param {number} [weight=1] - Weight for the removal
   * @param {Object} [stats] - Optional stats object
   * @returns {boolean} True if removal was tracked, false if factId wasn't found
   */
  remove(encodedVec, factId = null, weight = 1, stats) {
    if (factId !== null && !this._factIds.has(factId)) {
      console.warn(`HrrMemory.remove: factId "${factId}" was not previously added`);
      return false;
    }
    addScaledInto(this.vec, encodedVec, -weight, stats);
    if (factId !== null) {
      this._factIds.delete(factId);
    }
    return true;
  }

  retrieve(out, sKey, rKey, stats) {
    return mulConj2Into(out, this.vec, sKey, rKey, stats);
  }

  get itemCount() {
    return this._factIds.size;
  }
}
