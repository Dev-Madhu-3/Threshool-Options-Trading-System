// src/core/tradeQualification.js (updated)
const { PrismaClient } = require("@prisma/client");
const { calculateDaysToExpiry } = require("../utils/calculations");
const tradeIntentLogger = require("./tradeIntentLogger");

const prisma = new PrismaClient();

/**
 * Trade Qualification Module with Trade Intent Logging
 * Filters and qualifies trades based on confluence and other criteria
 */
class TradeQualification {
  constructor() {
    this.minConfluenceScore = 60; // Minimum confluence score to consider a trade
    this.maxDaysToExpiry = 45; // Maximum days to expiry for trades
    this.minDaysToExpiry = 1; // Minimum days to expiry for trades
    this.minLiquidity = 100; // Minimum liquidity score
    this.maxOpenPositions = 5; // Maximum open positions at any time
  }

  /**
   * Qualify trades based on confluence and other criteria
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} snapshot - Market snapshot
   * @param {Object} regime - Current market regime
   * @returns {Object} Trade qualification result
   */
  async qualifyTrade(confluence, snapshot, regime) {
    try {
      // Check if confluence is valid
      if (!confluence.isValid || confluence.score < this.minConfluenceScore) {
        return {
          isQualified: false,
          reason: `Confluence score too low: ${confluence.score} < ${this.minConfluenceScore}`,
          criteria: {
            confluenceScore: {
              value: confluence.score,
              min: this.minConfluenceScore,
              passed: confluence.score >= this.minConfluenceScore,
            },
          },
        };
      }

      // Check days to expiry
      const daysToExpiry = calculateDaysToExpiry(snapshot.expiry);
      if (
        daysToExpiry > this.maxDaysToExpiry ||
        daysToExpiry < this.minDaysToExpiry
      ) {
        return {
          isQualified: false,
          reason: `Days to expiry out of range: ${daysToExpiry} (min: ${this.minDaysToExpiry}, max: ${this.maxDaysToExpiry})`,
          criteria: {
            daysToExpiry: {
              value: daysToExpiry,
              min: this.minDaysToExpiry,
              max: this.maxDaysToExpiry,
              passed:
                daysToExpiry >= this.minDaysToExpiry &&
                daysToExpiry <= this.maxDaysToExpiry,
            },
          },
        };
      }

      // Check liquidity
      const avgLiquidity = this.calculateAverageLiquidity(snapshot.options);
      if (avgLiquidity < this.minLiquidity) {
        return {
          isQualified: false,
          reason: `Average liquidity too low: ${avgLiquidity} < ${this.minLiquidity}`,
          criteria: {
            liquidity: {
              value: avgLiquidity,
              min: this.minLiquidity,
              passed: avgLiquidity >= this.minLiquidity,
            },
          },
        };
      }

      // Check open positions
      const openPositions = await this.getOpenPositions(snapshot.symbol);
      if (openPositions.length >= this.maxOpenPositions) {
        return {
          isQualified: false,
          reason: `Too many open positions: ${openPositions.length} >= ${this.maxOpenPositions}`,
          criteria: {
            openPositions: {
              value: openPositions.length,
              max: this.maxOpenPositions,
              passed: openPositions.length < this.maxOpenPositions,
            },
          },
        };
      }

      // Check for similar existing positions
      const similarPositions = await this.getSimilarPositions(
        snapshot.symbol,
        confluence.overallBias
      );
      if (similarPositions.length > 0) {
        return {
          isQualified: false,
          reason: `Similar position already exists: ${similarPositions.length}`,
          criteria: {
            similarPositions: {
              value: similarPositions.length,
              max: 0,
              passed: similarPositions.length === 0,
            },
          },
        };
      }

      // All criteria passed
      return {
        isQualified: true,
        reason: "Trade qualified",
        criteria: {
          confluenceScore: {
            value: confluence.score,
            min: this.minConfluenceScore,
            passed: true,
          },
          daysToExpiry: {
            value: daysToExpiry,
            min: this.minDaysToExpiry,
            max: this.maxDaysToExpiry,
            passed: true,
          },
          liquidity: {
            value: avgLiquidity,
            min: this.minLiquidity,
            passed: true,
          },
          openPositions: {
            value: openPositions.length,
            max: this.maxOpenPositions,
            passed: true,
          },
          similarPositions: {
            value: similarPositions.length,
            max: 0,
            passed: true,
          },
        },
        tradeDirection: confluence.overallBias,
        confluence,
      };
    } catch (error) {
      console.error("Error in Trade Qualification:", error);
      return {
        isQualified: false,
        reason: `Error in qualification: ${error.message}`,
        criteria: {},
      };
    }
  }

  /**
   * Create and log trade intent before execution
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} regime - Current market regime
   * @param {Object} theories - Theory scores
   * @param {Object} riskReward - Risk-reward analysis
   * @returns {Object} Trade intent
   */
  async createAndLogTradeIntent(
    trade,
    snapshot,
    confluence,
    regime,
    theories,
    riskReward
  ) {
    try {
      // Create a temporary trade record to get an ID
      const tempTrade = await prisma.trade.create({
        data: {
          symbol: snapshot.symbol,
          timestamp: new Date(),
          entryTime: new Date(),
          status: "pending",
          type: trade.type,
          strikes: trade.strikes,
          expiry: new Date(snapshot.expiry),
          entryPrice: riskReward.positionCost,
          quantity: trade.quantity || riskReward.positionSize,
          confluenceScore: confluence.score,
          regimeAtEntry: regime.type,
          theoriesAtEntry: theories,
          expectedRisk: riskReward.effectiveRisk,
          expectedReward: riskReward.expectedReward,
          riskRewardRatio: riskReward.riskRewardRatio,
          entryReason: {
            confluence: confluence.explanation,
            riskReward: riskReward,
            selection: trade.selectionReason,
          },
        },
      });

      // Update trade object with ID
      trade.id = tempTrade.id;

      // Log trade intent
      const tradeIntent = await tradeIntentLogger.logTradeIntent(
        tempTrade,
        regime,
        theories,
        confluence,
        riskReward
      );

      return {
        trade: tempTrade,
        tradeIntent,
      };
    } catch (error) {
      console.error("Error creating and logging trade intent:", error);
      throw error;
    }
  }

  // ... rest of the methods remain the same

  /**
   * Calculate average liquidity across options
   * @param {Array} options - Array of option data
   * @returns {number} Average liquidity
   */
  calculateAverageLiquidity(options) {
    if (!options || options.length === 0) {
      return 0;
    }

    const totalLiquidity = options.reduce(
      (sum, opt) => sum + opt.liquidityScore,
      0
    );
    return totalLiquidity / options.length;
  }

  /**
   * Get open positions for a symbol
   * @param {string} symbol - Symbol
   * @returns {Array} Array of open positions
   */
  async getOpenPositions(symbol) {
    try {
      const openPositions = await prisma.trade.findMany({
        where: {
          symbol,
          status: "open",
        },
      });

      return openPositions;
    } catch (error) {
      console.error("Error getting open positions:", error);
      return [];
    }
  }

  /**
   * Get similar positions based on directional bias
   * @param {string} symbol - Symbol
   * @param {string} bias - Directional bias
   * @returns {Array} Array of similar positions
   */
  async getSimilarPositions(symbol, bias) {
    try {
      // Get recent trades (last 7 days)
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

      const recentTrades = await prisma.trade.findMany({
        where: {
          symbol,
          entryTime: {
            gte: sevenDaysAgo,
          },
          status: "open",
        },
      });

      // Filter by bias
      let similarPositions = [];
      if (bias === "bullish") {
        similarPositions = recentTrades.filter((trade) => trade.type === "CE");
      } else if (bias === "bearish") {
        similarPositions = recentTrades.filter((trade) => trade.type === "PE");
      }

      return similarPositions;
    } catch (error) {
      console.error("Error getting similar positions:", error);
      return [];
    }
  }
}

module.exports = new TradeQualification();
