// src/core/tradeIntentLogger.js
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

/**
 * Trade Intent Logger
 * Logs WHY a trade was entered - not just what happened
 */
class TradeIntentLogger {
  /**
   * Log trade intent before execution
   * @param {Object} trade - Trade object
   * @param {Object} regime - Current regime
   * @param {Object} theories - Theory scores
   * @param {Object} confluence - Confluence analysis
   * @param {Object} riskReward - Risk-reward analysis
   * @returns {Object} Created trade intent
   */
  async logTradeIntent(trade, regime, theories, confluence, riskReward) {
    try {
      // Calculate expected IV move based on theories
      const expectedIVMove = this.calculateExpectedIVMove(theories);

      // Calculate expected hold time based on regime and theories
      const expectedHoldTime = this.calculateExpectedHoldTime(regime, theories);

      // Create trade intent record
      const tradeIntent = await prisma.tradeIntent.create({
        data: {
          tradeId: trade.id,
          regime: regime.type,
          allowedTheories: regime.allowedTheories || [],
          theoryScores: theories,
          confluenceScore: confluence.score,
          expectedIVMove,
          expectedHoldTime,
          expectedRR: riskReward.riskRewardRatio,
          timestamp: new Date(),
        },
      });

      console.log(`Trade intent logged for trade ${trade.id}`);
      return tradeIntent;
    } catch (error) {
      console.error("Error logging trade intent:", error);
      throw error;
    }
  }

  /**
   * Calculate expected IV move based on theories
   * @param {Array} theories - Theory scores
   * @returns {number} Expected IV move (percentage)
   */
  calculateExpectedIVMove(theories) {
    let expectedIVMove = 0;

    for (const theory of theories) {
      if (theory.type === "ivExpansion" && theory.isValid) {
        // Higher IV expansion score = higher expected IV move
        expectedIVMove += (theory.score / 100) * 0.3; // Max 30% IV move
      }

      if (theory.type === "oiCompression" && theory.isValid) {
        // OI compression can lead to gamma burst, which affects IV
        expectedIVMove += (theory.score / 100) * 0.2; // Max 20% IV move
      }
    }

    return Math.min(0.5, expectedIVMove); // Cap at 50% IV move
  }

  /**
   * Calculate expected hold time based on regime and theories
   * @param {Object} regime - Current regime
   * @param {Array} theories - Theory scores
   * @returns {number} Expected hold time (in days)
   */
  calculateExpectedHoldTime(regime, theories) {
    let baseHoldTime = 7; // Default 7 days

    // Adjust based on regime
    switch (regime.type) {
      case "compression":
        baseHoldTime = 5; // Compression regimes resolve faster
        break;
      case "expansion":
        baseHoldTime = 3; // Expansion regimes resolve quickly
        break;
      case "highIVTrend":
        baseHoldTime = 10; // High IV trends may take longer
        break;
      case "ivExhaustion":
        baseHoldTime = 2; // IV exhaustion resolves very quickly
        break;
      case "expiryDistortion":
        baseHoldTime = 1; // Expiry distortion resolves in 1-2 days
        break;
    }

    // Adjust based on theories
    for (const theory of theories) {
      if (theory.type === "ivExpansion" && theory.isValid) {
        // IV expansion theories suggest faster resolution
        baseHoldTime *= 1 - (theory.score / 100) * 0.5;
      }

      if (theory.type === "strikeMagnet" && theory.isValid) {
        // Strike magnet theories suggest faster resolution
        baseHoldTime *= 1 - (theory.score / 100) * 0.3;
      }
    }

    return Math.max(1, Math.round(baseHoldTime)); // Minimum 1 day
  }

  /**
   * Get trade intent for a trade
   * @param {string} tradeId - Trade ID
   * @returns {Object} Trade intent
   */
  async getTradeIntent(tradeId) {
    try {
      const tradeIntent = await prisma.tradeIntent.findUnique({
        where: { tradeId },
      });

      return tradeIntent;
    } catch (error) {
      console.error("Error getting trade intent:", error);
      return null;
    }
  }

  /**
   * Analyze trade intent accuracy
   * @param {string} tradeId - Trade ID
   * @returns {Object} Analysis results
   */
  async analyzeTradeIntentAccuracy(tradeId) {
    try {
      // Get trade intent
      const tradeIntent = await this.getTradeIntent(tradeId);
      if (!tradeIntent) {
        return { error: "Trade intent not found" };
      }

      // Get trade
      const trade = await prisma.trade.findUnique({
        where: { id: tradeId },
      });

      if (!trade || trade.status !== "closed") {
        return { error: "Trade not closed" };
      }

      // Calculate actual hold time
      const actualHoldTime = Math.ceil(
        (new Date(trade.exitTime) - new Date(trade.entryTime)) /
          (1000 * 60 * 60 * 24)
      );

      // Calculate actual IV move
      const actualIVMove = await this.calculateActualIVMove(trade);

      // Calculate actual risk-reward
      const actualRR = trade.actualReward / trade.actualRisk;

      // Calculate accuracy metrics
      const holdTimeAccuracy =
        1 -
        Math.abs(actualHoldTime - tradeIntent.expectedHoldTime) /
          tradeIntent.expectedHoldTime;
      const ivMoveAccuracy =
        1 -
        Math.abs(actualIVMove - tradeIntent.expectedIVMove) /
          Math.abs(tradeIntent.expectedIVMove);
      const rrAccuracy =
        1 -
        Math.abs(actualRR - tradeIntent.expectedRR) / tradeIntent.expectedRR;

      return {
        tradeIntent,
        actual: {
          holdTime: actualHoldTime,
          ivMove: actualIVMove,
          riskReward: actualRR,
        },
        accuracy: {
          holdTime: Math.max(0, holdTimeAccuracy),
          ivMove: Math.max(0, ivMoveAccuracy),
          riskReward: Math.max(0, rrAccuracy),
          overall:
            (Math.max(0, holdTimeAccuracy) +
              Math.max(0, ivMoveAccuracy) +
              Math.max(0, rrAccuracy)) /
            3,
        },
      };
    } catch (error) {
      console.error("Error analyzing trade intent accuracy:", error);
      return { error: error.message };
    }
  }

  /**
   * Calculate actual IV move for a trade
   * @param {Object} trade - Trade object
   * @returns {number} Actual IV move (percentage)
   */
  async calculateActualIVMove(trade) {
    try {
      // Get entry snapshot
      const entrySnapshot = await prisma.marketSnapshot.findFirst({
        where: {
          symbol: trade.symbol,
          expiry: trade.expiry,
          timestamp: {
            lte: trade.entryTime,
          },
        },
        include: {
          options: true,
        },
        orderBy: {
          timestamp: "desc",
        },
      });

      // Get exit snapshot
      const exitSnapshot = await prisma.marketSnapshot.findFirst({
        where: {
          symbol: trade.symbol,
          expiry: trade.expiry,
          timestamp: {
            lte: trade.exitTime,
          },
        },
        include: {
          options: true,
        },
        orderBy: {
          timestamp: "desc",
        },
      });

      if (!entrySnapshot || !exitSnapshot) {
        return 0;
      }

      // Calculate average IV for entry and exit
      const entryIV = this.calculateAverageIV(entrySnapshot);
      const exitIV = this.calculateAverageIV(exitSnapshot);

      // Calculate IV change
      const ivChange = (exitIV - entryIV) / entryIV;

      return ivChange;
    } catch (error) {
      console.error("Error calculating actual IV move:", error);
      return 0;
    }
  }

  /**
   * Calculate average IV for a snapshot
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Average IV
   */
  calculateAverageIV(snapshot) {
    if (!snapshot || !snapshot.options || snapshot.options.length === 0) {
      return 0;
    }

    const totalIV = snapshot.options.reduce(
      (sum, opt) => sum + opt.impliedVol,
      0
    );
    return totalIV / snapshot.options.length;
  }

  /**
   * Get trade intent statistics
   * @returns {Object} Trade intent statistics
   */
  async getTradeIntentStatistics() {
    try {
      // Get all trade intents
      const tradeIntents = await prisma.tradeIntent.findMany({
        include: {
          trade: true,
        },
      });

      // Filter for closed trades
      const closedTradeIntents = tradeIntents.filter(
        (intent) => intent.trade.status === "closed"
      );

      if (closedTradeIntents.length === 0) {
        return {
          totalIntents: tradeIntents.length,
          closedIntents: 0,
          averageAccuracy: 0,
        };
      }

      // Calculate accuracy for each closed trade
      const accuracies = [];

      for (const intent of closedTradeIntents) {
        const analysis = await this.analyzeTradeIntentAccuracy(intent.tradeId);
        if (analysis.accuracy) {
          accuracies.push(analysis.accuracy.overall);
        }
      }

      // Calculate average accuracy
      const averageAccuracy =
        accuracies.length > 0
          ? accuracies.reduce((sum, accuracy) => sum + accuracy, 0) /
            accuracies.length
          : 0;

      return {
        totalIntents: tradeIntents.length,
        closedIntents: closedTradeIntents.length,
        averageAccuracy,
      };
    } catch (error) {
      console.error("Error getting trade intent statistics:", error);
      return {
        error: error.message,
      };
    }
  }
}

module.exports = new TradeIntentLogger();
