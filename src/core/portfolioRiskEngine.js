// src/core/portfolioRiskEngine.js

/**
 * Portfolio-Level Risk Engine
 * Manages risk at the portfolio level, not just per trade
 */
class PortfolioRiskEngine {
  constructor() {
    this.state = {
      dailyRiskBudget: 5000,
      maxRegimeRisk: 2000,
      maxDrawdown: 10000,
      currentDayRisk: 0,
      currentRegimeRisk: {},
      currentDrawdown: 0,
      peakValue: 100000,
      lastResetDate: new Date().toDateString(),
    };

    // Initialize state from database
    this.initializeState();
  }

  /**
   * Initialize state from database
   */
  async initializeState() {
    try {
      const savedState = await prisma.riskSnapshot.findFirst({
        orderBy: { timestamp: "desc" },
      });

      if (savedState) {
        this.state = { ...this.state, ...savedState };

        // Check if we need to reset daily counters
        const today = new Date().toDateString();
        if (this.state.lastResetDate !== today) {
          this.resetDailyCounters();
        }
      }

      console.log("Portfolio Risk Engine initialized");
    } catch (error) {
      console.error("Error initializing Portfolio Risk Engine:", error);
    }
  }

  /**
   * Calculate position size based on portfolio risk
   * @param {Object} trade - Trade object
   * @param {Object} riskReward - Risk-reward analysis
   * @param {Object} regime - Current regime
   * @returns {Object} Adjusted position size and risk
   */
  async calculatePositionSize(trade, riskReward, regime) {
    // Get base position size
    let positionSize = riskReward.positionSize;

    // Adjust for daily risk budget
    const remainingDailyRisk =
      this.state.dailyRiskBudget - this.state.currentDayRisk;
    const maxPositionSizeByDailyRisk = Math.floor(
      remainingDailyRisk / riskReward.effectiveRisk
    );
    positionSize = Math.min(positionSize, maxPositionSizeByDailyRisk);

    // Adjust for regime risk
    if (!this.state.currentRegimeRisk[regime.type]) {
      this.state.currentRegimeRisk[regime.type] = 0;
    }

    const remainingRegimeRisk =
      this.state.maxRegimeRisk - this.state.currentRegimeRisk[regime.type];
    const maxPositionSizeByRegimeRisk = Math.floor(
      remainingRegimeRisk / riskReward.effectiveRisk
    );
    positionSize = Math.min(positionSize, maxPositionSizeByRegimeRisk);

    // Adjust for drawdown
    const drawdownAdjustment = this.calculateDrawdownAdjustment();
    positionSize = Math.floor(positionSize * drawdownAdjustment);

    // Ensure minimum position size of 1
    positionSize = Math.max(1, positionSize);

    return {
      positionSize,
      riskFactors: {
        dailyRiskLimit: remainingDailyRisk,
        regimeRiskLimit: remainingRegimeRisk,
        drawdownAdjustment,
      },
    };
  }

  /**
   * Register trade risk
   * @param {string} tradeId - Trade ID
   * @param {number} risk - Trade risk
   * @param {string} regime - Regime at trade entry
   */
  async registerTradeRisk(tradeId, risk, regime) {
    // Update daily risk
    this.state.currentDayRisk += risk;

    // Update regime risk
    if (!this.state.currentRegimeRisk[regime]) {
      this.state.currentRegimeRisk[regime] = 0;
    }
    this.state.currentRegimeRisk[regime] += risk;

    // Save state
    await this.saveState();

    console.log(
      `Portfolio Risk: Registered trade ${tradeId}. Daily risk: ${this.state.currentDayRisk}`
    );
  }

  /**
   * Register trade result
   * @param {string} tradeId - Trade ID
   * @param {number} pnl - Trade P&L
   * @param {number} risk - Trade risk
   * @param {string} regime - Regime at trade entry
   */
  async registerTradeResult(tradeId, pnl, risk, regime) {
    // Update daily risk (reduce if profitable)
    if (pnl > 0) {
      this.state.currentDayRisk = Math.max(
        0,
        this.state.currentDayRisk - risk * 0.5
      );
    }

    // Update regime risk (reduce if profitable)
    if (pnl > 0 && this.state.currentRegimeRisk[regime]) {
      this.state.currentRegimeRisk[regime] = Math.max(
        0,
        this.state.currentRegimeRisk[regime] - risk * 0.5
      );
    }

    // Update drawdown
    this.updateDrawdown(pnl);

    // Save state
    await this.saveState();

    console.log(
      `Portfolio Risk: Trade result ${tradeId}. P&L: ${pnl}. Drawdown: ${this.state.currentDrawdown}`
    );
  }

  /**
   * Calculate drawdown adjustment
   * @returns {number} Drawdown adjustment factor (0-1)
   */
  calculateDrawdownAdjustment() {
    // Reduce position size as drawdown increases
    const drawdownRatio = this.state.currentDrawdown / this.state.maxDrawdown;

    if (drawdownRatio < 0.2) {
      return 1.0; // No adjustment for small drawdowns
    } else if (drawdownRatio < 0.5) {
      return 0.8; // 20% reduction for moderate drawdowns
    } else if (drawdownRatio < 0.8) {
      return 0.5; // 50% reduction for large drawdowns
    } else {
      return 0.2; // 80% reduction for very large drawdowns
    }
  }

  /**
   * Update drawdown
   * @param {number} pnl - Trade P&L
   */
  updateDrawdown(pnl) {
    // Update peak value
    if (pnl > 0) {
      this.state.peakValue += pnl;
    }

    // Calculate current drawdown
    const currentValue = this.state.peakValue - this.state.currentDrawdown;
    this.state.currentDrawdown = this.state.peakValue - currentValue;
  }

  /**
   * Reset daily counters
   */
  async resetDailyCounters() {
    this.state.currentDayRisk = 0;
    this.state.lastResetDate = new Date().toDateString();

    await this.saveState();

    console.log("Portfolio Risk: Daily counters reset");
  }

  /**
   * Save state to database
   */
  async saveState() {
    try {
      await prisma.riskSnapshot.create({
        data: {
          timestamp: new Date(),
          totalExposure: this.state.currentDayRisk,
          maxDrawdown: this.state.currentDrawdown,
          dailyPnL: this.state.peakValue - 100000 - this.state.currentDrawdown,
          openPositions: 0, // Would need to be calculated
          riskMode:
            this.state.currentDrawdown > this.state.maxDrawdown * 0.5
              ? "DEFENSIVE"
              : "NORMAL",
        },
      });
    } catch (error) {
      console.error("Error saving portfolio risk state:", error);
    }
  }
}

// Singleton instance
const portfolioRiskEngine = new PortfolioRiskEngine();

module.exports = portfolioRiskEngine;
