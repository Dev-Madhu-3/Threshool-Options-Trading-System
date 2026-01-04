// src/data/snapshotManager.js
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

/**
 * Snapshot Manager
 * Manages market snapshots for backtesting and analysis
 */
class SnapshotManager {
  /**
   * Get the latest snapshot for a symbol
   * @param {string} symbol - Symbol
   * @param {string} expiry - Expiry date (optional)
   * @returns {Object} Latest snapshot
   */
  async getLatestSnapshot(symbol, expiry = null) {
    try {
      const whereClause = {
        symbol,
      };

      if (expiry) {
        whereClause.expiry = new Date(expiry);
      }

      const snapshot = await prisma.marketSnapshot.findFirst({
        where: whereClause,
        include: {
          options: true,
        },
        orderBy: {
          timestamp: "desc",
        },
      });

      return snapshot;
    } catch (error) {
      console.error("Error getting latest snapshot:", error);
      return null;
    }
  }

  /**
   * Get snapshots for a time range
   * @param {string} symbol - Symbol
   * @param {Date} startTime - Start time
   * @param {Date} endTime - End time
   * @param {string} expiry - Expiry date (optional)
   * @returns {Array} Array of snapshots
   */
  async getSnapshotsInRange(symbol, startTime, endTime, expiry = null) {
    try {
      const whereClause = {
        symbol,
        timestamp: {
          gte: startTime,
          lte: endTime,
        },
      };

      if (expiry) {
        whereClause.expiry = new Date(expiry);
      }

      const snapshots = await prisma.marketSnapshot.findMany({
        where: whereClause,
        include: {
          options: true,
        },
        orderBy: {
          timestamp: "asc",
        },
      });

      return snapshots;
    } catch (error) {
      console.error("Error getting snapshots in range:", error);
      return [];
    }
  }

  /**
   * Get snapshots for backtesting
   * @param {string} symbol - Symbol
   * @param {number} days - Number of days to look back
   * @param {string} expiry - Expiry date (optional)
   * @returns {Array} Array of snapshots
   */
  async getBacktestingSnapshots(symbol, days, expiry = null) {
    try {
      const endTime = new Date();
      const startTime = new Date(
        endTime.getTime() - days * 24 * 60 * 60 * 1000
      );

      return this.getSnapshotsInRange(symbol, startTime, endTime, expiry);
    } catch (error) {
      console.error("Error getting backtesting snapshots:", error);
      return [];
    }
  }

  /**
   * Clean up old snapshots
   * @param {number} daysToKeep - Number of days to keep
   * @returns {number} Number of snapshots deleted
   */
  async cleanupOldSnapshots(daysToKeep = 90) {
    try {
      const cutoffDate = new Date(
        Date.now() - daysToKeep * 24 * 60 * 60 * 1000
      );

      const result = await prisma.marketSnapshot.deleteMany({
        where: {
          timestamp: {
            lt: cutoffDate,
          },
        },
      });

      console.log(`Cleaned up ${result.count} old snapshots`);
      return result.count;
    } catch (error) {
      console.error("Error cleaning up old snapshots:", error);
      return 0;
    }
  }
}

module.exports = new SnapshotManager();
