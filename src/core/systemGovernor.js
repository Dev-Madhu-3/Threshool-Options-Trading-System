// src/core/systemGovernor.js
const { PrismaClient } = require("@prisma/client");
const thresholds = require("../config/thresholds");
const loggingService = require("../services/loggingService");
const { publishToRedis } = require("../config/redis");

const prisma = new PrismaClient();

/**
 * System Governor
 * Global orchestration authority for system-wide trading decisions
 */
class SystemGovernor {
  constructor() {
    this.state = {
      tradingEnabled: true,
      maxTradesPerDay: 10,
      maxLossPerDay: 2000,
      maxLossPerRegime: 1000,
      consecutiveLossLimit: 3,
      volatilityShockPause: true,
      regimeLockEnabled: true,

      // Current state
      tradesToday: 0,
      lossToday: 0,
      consecutiveLosses: 0,
      lastResetDate: new Date().toDateString(),
      currentRegime: "unknown",
      regimeLossTracker: {},
      pausedUntil: null,
      pauseReason: null,
      lastVolatilityCheck: new Date(),
      volatilityBaseline: null,
    };

    // Initialize state from database
    this.initializeState();
  }

  /**
   * Initialize state from database
   */
  async initializeState() {
    try {
      const savedState = await prisma.systemState.findFirst({
        orderBy: { timestamp: "desc" },
      });

      if (savedState) {
        this.state = { ...this.state, ...savedState.state.governor };

        // Check if we need to reset daily counters
        const today = new Date().toDateString();
        if (this.state.lastResetDate !== today) {
          this.resetDailyCounters();
        }

        // Check if pause has expired
        if (
          this.state.pausedUntil &&
          new Date() > new Date(this.state.pausedUntil)
        ) {
          this.state.pausedUntil = null;
          this.state.pauseReason = null;
        }
      }

      // Save initial state
      await this.saveState();

      console.log("System Governor initialized");
    } catch (error) {
      console.error("Error initializing System Governor:", error);
    }
  }

  /**
   * Check if the system should trade right now
   * @param {string} symbol - Symbol to trade
   * @param {Object} regime - Current regime
   * @param {Object} marketData - Current market data
   * @returns {Object} Decision with reason
   */
  async shouldTrade(symbol, regime, marketData) {
    // Check if system is paused
    if (
      this.state.pausedUntil &&
      new Date() < new Date(this.state.pausedUntil)
    ) {
      return {
        allowed: false,
        reason: `System paused until ${this.state.pausedUntil}: ${this.state.pauseReason}`,
        governorAction: "SYSTEM_PAUSED",
      };
    }

    // Check if trading is enabled
    if (!this.state.tradingEnabled) {
      return {
        allowed: false,
        reason: "Trading is disabled by system configuration",
        governorAction: "TRADING_DISABLED",
      };
    }

    // Check daily trade limit
    if (this.state.tradesToday >= this.state.maxTradesPerDay) {
      return {
        allowed: false,
        reason: `Daily trade limit reached: ${this.state.tradesToday}/${this.state.maxTradesPerDay}`,
        governorAction: "DAILY_LIMIT_REACHED",
      };
    }

    // Check daily loss limit
    if (this.state.lossToday >= this.state.maxLossPerDay) {
      return {
        allowed: false,
        reason: `Daily loss limit reached: ${this.state.lossToday}/${this.state.maxLossPerDay}`,
        governorAction: "DAILY_LOSS_LIMIT",
      };
    }

    // Check consecutive loss limit
    if (this.state.consecutiveLosses >= this.state.consecutiveLossLimit) {
      return {
        allowed: false,
        reason: `Consecutive loss limit reached: ${this.state.consecutiveLosses}/${this.state.consecutiveLossLimit}`,
        governorAction: "CONSECUTIVE_LOSS_LIMIT",
      };
    }

    // Check regime lock
    if (this.state.regimeLockEnabled) {
      const regimeCheck = this.checkRegimeLock(regime);
      if (!regimeCheck.allowed) {
        return regimeCheck;
      }
    }

    // Check for volatility shock
    if (this.state.volatilityShockPause) {
      const volatilityCheck = this.checkVolatilityShock(marketData);
      if (!volatilityCheck.allowed) {
        return volatilityCheck;
      }
    }

    // All checks passed
    return {
      allowed: true,
      reason: "All system checks passed",
      governorAction: "APPROVED",
    };
  }

  /**
   * Check if trading should be locked for the current regime
   * @param {Object} regime - Current regime
   * @returns {Object} Regime lock decision
   */
  checkRegimeLock(regime) {
    // Update current regime
    this.state.currentRegime = regime.type;

    // Initialize regime loss tracker if needed
    if (!this.state.regimeLossTracker[regime.type]) {
      this.state.regimeLossTracker[regime.type] = 0;
    }

    // Check if we've lost too much in this regime
    if (
      this.state.regimeLossTracker[regime.type] >= this.state.maxLossPerRegime
    ) {
      return {
        allowed: false,
        reason: `Regime lock: Too much loss in ${regime.type} regime (${
          this.state.regimeLossTracker[regime.type]
        }/${this.state.maxLossPerRegime})`,
        governorAction: "REGIME_LOCK",
      };
    }

    // Check for specific regime restrictions
    const regimeRestrictions = {
      ivExhaustion: {
        allowed: false,
        reason: "Trading disabled during IV exhaustion regime",
        governorAction: "REGIME_RESTRICTION",
      },
      expiryDistortion: {
        maxTradesPerDay: 3,
        reason: "Limited trading during expiry distortion",
        governorAction: "REGIME_LIMITATION",
      },
    };

    const restriction = regimeRestrictions[regime.type];
    if (restriction) {
      if (!restriction.allowed) {
        return restriction;
      }

      if (
        restriction.maxTradesPerDay &&
        this.state.tradesToday >= restriction.maxTradesPerDay
      ) {
        return {
          allowed: false,
          reason: `${restriction.reason}: ${this.state.tradesToday}/${restriction.maxTradesPerDay}`,
          governorAction: "REGIME_LIMITATION",
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Check for volatility shock
   * @param {Object} marketData - Current market data
   * @returns {Object} Volatility check decision
   */
  checkVolatilityShock(marketData) {
    // Initialize volatility baseline if needed
    if (!this.state.volatilityBaseline) {
      this.state.volatilityBaseline = marketData.avgIV || 0.2;
      this.state.lastVolatilityCheck = new Date();
      return { allowed: true };
    }

    // Check if IV has spiked too much
    const ivSpike =
      (marketData.avgIV - this.state.volatilityBaseline) /
      this.state.volatilityBaseline;

    if (ivSpike > 0.5) {
      // 50% IV spike
      // Pause trading for 30 minutes
      const pauseUntil = new Date(Date.now() + 30 * 60 * 1000);
      this.state.pausedUntil = pauseUntil.toISOString();
      this.state.pauseReason = `Volatility shock detected: IV spike ${ivSpike.toFixed(
        2
      )}%`;

      return {
        allowed: false,
        reason: this.state.pauseReason,
        governorAction: "VOLATILITY_SHOCK_PAUSE",
      };
    }

    // Update volatility baseline periodically
    const now = new Date();
    const minutesSinceLastCheck =
      (now - this.state.lastVolatilityCheck) / (1000 * 60);

    if (minutesSinceLastCheck > 60) {
      // Update every hour
      // Use exponential moving average for baseline
      const alpha = 0.1;
      this.state.volatilityBaseline =
        alpha * marketData.avgIV + (1 - alpha) * this.state.volatilityBaseline;
      this.state.lastVolatilityCheck = now;
    }

    return { allowed: true };
  }

  /**
   * Register a new trade
   * @param {string} tradeId - Trade ID
   * @param {string} symbol - Symbol
   * @param {Object} regime - Current regime
   */
  async registerTrade(tradeId, symbol, regime) {
    this.state.tradesToday++;
    this.state.currentRegime = regime.type;

    await this.saveState();

    console.log(
      `Governor: Trade registered ${tradeId} (${symbol}). Trades today: ${this.state.tradesToday}`
    );
  }

  /**
   * Register a trade result
   * @param {string} tradeId - Trade ID
   * @param {number} pnl - Trade P&L
   * @param {Object} regime - Regime at trade entry
   */
  async registerTradeResult(tradeId, pnl, regime) {
    // Update loss tracking
    if (pnl < 0) {
      const loss = Math.abs(pnl);
      this.state.lossToday += loss;
      this.state.consecutiveLosses++;

      // Update regime loss tracker
      if (!this.state.regimeLossTracker[regime.type]) {
        this.state.regimeLossTracker[regime.type] = 0;
      }
      this.state.regimeLossTracker[regime.type] += loss;

      // Check if we need to pause trading
      if (this.state.consecutiveLosses >= this.state.consecutiveLossLimit) {
        const pauseUntil = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours
        this.state.pausedUntil = pauseUntil.toISOString();
        this.state.pauseReason = `Consecutive losses limit reached: ${this.state.consecutiveLosses}`;

        await loggingService.logEvent("System paused by governor", {
          reason: this.state.pauseReason,
          pauseUntil: this.state.pausedUntil,
        });

        await publishToRedis("governor:pause", {
          reason: this.state.pauseReason,
          pauseUntil: this.state.pausedUntil,
        });
      }

      // Check if we need to stop trading for the day
      if (this.state.lossToday >= this.state.maxLossPerDay) {
        this.state.tradingEnabled = false;

        await loggingService.logEvent("Trading disabled by governor", {
          reason: `Daily loss limit reached: ${this.state.lossToday}`,
          tradesToday: this.state.tradesToday,
        });

        await publishToRedis("governor:disable", {
          reason: `Daily loss limit reached: ${this.state.lossToday}`,
          tradesToday: this.state.tradesToday,
        });
      }
    } else {
      // Reset consecutive losses on profitable trade
      this.state.consecutiveLosses = 0;
    }

    await this.saveState();

    console.log(
      `Governor: Trade result ${tradeId}. P&L: ${pnl}. Consecutive losses: ${this.state.consecutiveLosses}`
    );
  }

  /**
   * Reset daily counters
   */
  async resetDailyCounters() {
    this.state.tradesToday = 0;
    this.state.lossToday = 0;
    this.state.consecutiveLosses = 0;
    this.state.lastResetDate = new Date().toDateString();

    // Re-enable trading if it was disabled due to daily limits
    if (!this.state.tradingEnabled) {
      this.state.tradingEnabled = true;

      await loggingService.logEvent("Trading re-enabled by governor", {
        reason: "Daily reset",
      });

      await publishToRedis("governor:enable", {
        reason: "Daily reset",
      });
    }

    await this.saveState();

    console.log("Governor: Daily counters reset");
  }

  /**
   * Get current governor state
   * @returns {Object} Current state
   */
  getState() {
    return { ...this.state };
  }

  /**
   * Save state to database
   */
  async saveState() {
    try {
      await prisma.systemState.create({
        data: {
          state: {
            governor: this.state,
          },
          timestamp: new Date(),
        },
      });
    } catch (error) {
      console.error("Error saving governor state:", error);
    }
  }
}

// Singleton instance
const systemGovernor = new SystemGovernor();

module.exports = systemGovernor;
