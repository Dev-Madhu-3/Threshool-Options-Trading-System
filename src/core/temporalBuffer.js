// src/core/temporalBuffer.js
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

/**
 * Temporal Buffer for storing and analyzing rolling window data
 */
class TemporalBuffer {
  constructor() {
    this.buffers = new Map(); // symbol -> buffer data
    this.maxBufferSize = 100; // Maximum snapshots to keep
  }

  /**
   * Add a snapshot to the buffer
   * @param {string} symbol - Symbol
   * @param {Object} snapshot - Market snapshot
   */
  addSnapshot(symbol, snapshot) {
    if (!this.buffers.has(symbol)) {
      this.buffers.set(symbol, {
        snapshots: [],
        strikeData: new Map(), // strike -> array of values
      });
    }

    const buffer = this.buffers.get(symbol);

    // Add snapshot to main buffer
    buffer.snapshots.push({
      ...snapshot,
      timestamp: new Date(),
    });

    // Limit buffer size
    if (buffer.snapshots.length > this.maxBufferSize) {
      buffer.snapshots.shift();
    }

    // Update strike-specific data
    if (snapshot.options) {
      for (const option of snapshot.options) {
        const strikeKey = `${option.strike}_${option.type}`;

        if (!buffer.strikeData.has(strikeKey)) {
          buffer.strikeData.set(strikeKey, []);
        }

        const strikeBuffer = buffer.strikeData.get(strikeKey);
        strikeBuffer.push({
          timestamp: new Date(),
          iv: option.impliedVol,
          oi: option.openInterest,
          volume: option.volume,
          delta: option.delta,
          gamma: option.gamma,
          theta: option.theta,
          vega: option.vega,
          liquidity: option.liquidityScore,
        });

        // Limit strike buffer size
        if (strikeBuffer.length > this.maxBufferSize) {
          strikeBuffer.shift();
        }
      }
    }
  }

  /**
   * Get a window of data for a specific strike
   * @param {string} symbol - Symbol
   * @param {string} strike - Strike price
   * @param {string} type - Option type (CE/PE)
   * @param {number} seconds - Window size in seconds
   * @returns {Array} Window of data
   */
  getWindow(symbol, strike, type, seconds) {
    if (!this.buffers.has(symbol)) {
      return [];
    }

    const buffer = this.buffers.get(symbol);
    const strikeKey = `${strike}_${type}`;

    if (!buffer.strikeData.has(strikeKey)) {
      return [];
    }

    const strikeBuffer = buffer.strikeData.get(strikeKey);
    const cutoffTime = new Date(Date.now() - seconds * 1000);

    return strikeBuffer.filter((data) => data.timestamp >= cutoffTime);
  }

  /**
   * Count consecutive occurrences of a condition
   * @param {string} symbol - Symbol
   * @param {string} strike - Strike price
   * @param {string} type - Option type (CE/PE)
   * @param {number} seconds - Window size in seconds
   * @param {Function} conditionFn - Condition function
   * @returns {number} Count of consecutive occurrences
   */
  countConsecutive(symbol, strike, type, seconds, conditionFn) {
    const window = this.getWindow(symbol, strike, type, seconds);
    if (window.length === 0) {
      return 0;
    }

    // Check from most recent to oldest
    let count = 0;
    for (let i = window.length - 1; i >= 0; i--) {
      if (conditionFn(window[i])) {
        count++;
      } else {
        break;
      }
    }

    return count;
  }

  /**
   * Calculate slope of values in a window
   * @param {Array} values - Array of values
   * @returns {number} Slope
   */
  slope(values) {
    if (!values || values.length < 2) {
      return 0;
    }

    // Simple linear regression
    const n = values.length;
    const x = Array.from({ length: n }, (_, i) => i);
    const y = values;

    const sumX = x.reduce((sum, val) => sum + val, 0);
    const sumY = y.reduce((sum, val) => sum + val, 0);
    const sumXY = x.reduce((sum, val, i) => sum + val * y[i], 0);
    const sumXX = x.reduce((sum, val) => sum + val * val, 0);

    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);

    return slope;
  }

  /**
   * Get rate of change for a specific field
   * @param {string} symbol - Symbol
   * @param {string} strike - Strike price
   * @param {string} type - Option type (CE/PE)
   * @param {number} seconds - Window size in seconds
   * @param {string} field - Field to calculate ROC for
   * @returns {number} Rate of change
   */
  rateOfChange(symbol, strike, type, seconds, field) {
    const window = this.getWindow(symbol, strike, type, seconds);
    if (window.length < 2) {
      return 0;
    }

    const first = window[0];
    const last = window[window.length - 1];

    if (first[field] === 0) {
      return 0;
    }

    return (last[field] - first[field]) / first[field];
  }

  /**
   * Get recent snapshots for a symbol
   * @param {string} symbol - Symbol
   * @param {number} seconds - Window size in seconds
   * @returns {Array} Array of snapshots
   */
  getRecentSnapshots(symbol, seconds) {
    if (!this.buffers.has(symbol)) {
      return [];
    }

    const buffer = this.buffers.get(symbol);
    const cutoffTime = new Date(Date.now() - seconds * 1000);

    return buffer.snapshots.filter(
      (snapshot) => snapshot.timestamp >= cutoffTime
    );
  }

  /**
   * Clear buffer for a symbol
   * @param {string} symbol - Symbol
   */
  clearBuffer(symbol) {
    this.buffers.delete(symbol);
  }

  /**
   * Initialize buffer with historical data
   * @param {string} symbol - Symbol
   * @param {number} count - Number of historical snapshots to load
   */
  async initializeWithHistoricalData(symbol, count = 50) {
    try {
      // Get recent snapshots from database
      const snapshots = await prisma.marketSnapshot.findMany({
        where: { symbol },
        include: { options: true },
        orderBy: { timestamp: "desc" },
        take: count,
      });

      // Add snapshots to buffer (in reverse order to maintain chronological sequence)
      for (let i = snapshots.length - 1; i >= 0; i--) {
        this.addSnapshot(symbol, snapshots[i]);
      }

      console.log(
        `Initialized temporal buffer for ${symbol} with ${snapshots.length} snapshots`
      );
    } catch (error) {
      console.error(`Error initializing temporal buffer for ${symbol}:`, error);
    }
  }
}

// Singleton instance
const temporalBuffer = new TemporalBuffer();

module.exports = temporalBuffer;
