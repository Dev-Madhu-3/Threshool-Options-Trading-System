// src/core/riskRewardEngine.js
const {
  calculateDaysToExpiry,
  calculateProbability,
} = require("../utils/calculations");
const { getHistoricalData } = require("../data/dataProvider");

/**
 * Risk & Reward Engine with Non-Linear Risk Calculation
 */
class RiskRewardEngine {
  constructor() {
    this.minRiskRewardRatio = 1.0; // Minimum risk-reward ratio
    this.maxPositionSize = 0.02; // Maximum position size as percentage of portfolio

    // Risk factors
    this.thetaAccelerationFactor = 1.5; // How much theta accelerates near expiry
    this.liquidityDecayFactor = 1.2; // How much liquidity decay affects risk
    this.regimeRiskMultipliers = {
      compression: 0.8,
      expansion: 1.2,
      highIVTrend: 1.1,
      ivExhaustion: 1.5,
      expiryDistortion: 1.3,
    };
  }

  /**
   * Calculate risk and reward for a trade with non-linear risk
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} regime - Current market regime
   * @returns {Object} Risk-reward analysis
   */
  async calculateRiskReward(trade, snapshot, confluence, regime) {
    try {
      // Calculate basic metrics
      const daysToExpiry = calculateDaysToExpiry(snapshot.expiry);
      const { strikes, type, quantity } = trade;

      // Calculate position cost
      const positionCost = this.calculatePositionCost(trade, snapshot);

      // Calculate base risk
      const baseRisk = await this.calculateBaseRisk(trade, snapshot, regime);

      // Calculate risk multipliers
      const thetaAcceleration = this.calculateThetaAcceleration(daysToExpiry);
      const liquidityDecay = this.calculateLiquidityDecay(trade, snapshot);
      const regimeMultiplier = this.regimeRiskMultipliers[regime.type] || 1.0;

      // Calculate effective risk (non-linear)
      const effectiveRisk =
        baseRisk * thetaAcceleration * liquidityDecay * regimeMultiplier;

      // Calculate expected reward
      const expectedReward = await this.calculateExpectedReward(
        trade,
        snapshot,
        confluence,
        regime
      );

      // Calculate risk-reward ratio
      const riskRewardRatio = expectedReward / effectiveRisk;

      // Determine dominant risk factor
      const dominantRiskFactor = this.determineDominantRiskFactor(
        baseRisk,
        thetaAcceleration,
        liquidityDecay,
        regimeMultiplier
      );

      // Check if trade meets minimum risk-reward ratio
      const isAcceptable = riskRewardRatio >= this.minRiskRewardRatio;

      // Calculate position size
      const positionSize = this.calculatePositionSize(
        positionCost,
        effectiveRisk
      );

      // Calculate confidence-adjusted size
      const confidenceAdjustedSize = positionSize * (confluence.score / 100);

      // Calculate probability of success
      const probability = this.calculateProbabilityOfSuccess(
        trade,
        snapshot,
        confluence
      );

      // Calculate expected value
      const expectedValue =
        probability * expectedReward - (1 - probability) * effectiveRisk;

      return {
        positionCost,
        baseRisk,
        effectiveRisk,
        expectedReward,
        riskRewardRatio,
        isAcceptable,
        positionSize,
        confidenceAdjustedSize,
        probability,
        expectedValue,
        daysToExpiry,
        dominantRiskFactor,
        riskFactors: {
          thetaAcceleration,
          liquidityDecay,
          regimeMultiplier,
        },
        metrics: {
          minRiskRewardRatio: this.minRiskRewardRatio,
          maxPositionSize: this.maxPositionSize,
        },
      };
    } catch (error) {
      console.error("Error in Risk & Reward Engine:", error);
      return {
        error: `Error calculating risk-reward: ${error.message}`,
      };
    }
  }

  /**
   * Calculate base risk for a trade
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} regime - Current market regime
   * @returns {number} Base risk
   */
  async calculateBaseRisk(trade, snapshot, regime) {
    const { strikes, type } = trade;
    const { options } = snapshot;

    let baseRisk = 0;

    if (type === "single") {
      // Single option - max loss is premium paid
      const strike = strikes[0];
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        const midPrice = (option.bid + option.ask) / 2;
        baseRisk = midPrice * 100; // Per contract

        // Adjust for IV crush probability
        const ivCrushProbability = this.calculateIVCrushProbability(
          snapshot,
          regime
        );
        baseRisk *= 1 + ivCrushProbability * 0.5;

        // Add theta decay
        const daysToExpiry = calculateDaysToExpiry(snapshot.expiry);
        const thetaDecay = Math.abs(option.theta) * daysToExpiry;
        baseRisk += thetaDecay * 100;
      }
    } else if (type === "spread") {
      // Spread - max loss is defined by spread
      if (
        trade.spreadType === "creditCall" ||
        trade.spreadType === "creditPut"
      ) {
        // Credit spread - max loss is width of spread minus credit received
        const shortStrike = strikes.find((s) => s.action === "sell");
        const longStrike = strikes.find((s) => s.action === "buy");

        if (shortStrike && longStrike) {
          baseRisk =
            Math.abs(
              parseFloat(shortStrike.strike) - parseFloat(longStrike.strike)
            ) * 100;

          // Adjust for liquidity risk
          const liquidityRisk = this.calculateLiquidityRisk(trade, snapshot);
          baseRisk *= 1 + liquidityRisk;
        }
      } else if (
        trade.spreadType === "debitCall" ||
        trade.spreadType === "debitPut"
      ) {
        // Debit spread - max loss is debit paid
        baseRisk = this.calculatePositionCost(trade, snapshot) / trade.quantity;

        // Adjust for IV crush probability
        const ivCrushProbability = this.calculateIVCrushProbability(
          snapshot,
          regime
        );
        baseRisk *= 1 + ivCrushProbability * 0.3;
      } else if (trade.spreadType === "ironCondor") {
        // Iron condor - max loss is width of either spread
        const callSpread = strikes.filter((s) => s.type === "CE");
        const putSpread = strikes.filter((s) => s.type === "PE");

        if (callSpread.length >= 2 && putSpread.length >= 2) {
          const callSpreadWidth = Math.abs(
            parseFloat(callSpread[0].strike) - parseFloat(callSpread[1].strike)
          );
          const putSpreadWidth = Math.abs(
            parseFloat(putSpread[0].strike) - parseFloat(putSpread[1].strike)
          );

          baseRisk = Math.min(callSpreadWidth, putSpreadWidth) * 100;

          // Adjust for spread widening risk
          const spreadWideningRisk = this.calculateSpreadWideningRisk(
            trade,
            snapshot
          );
          baseRisk *= 1 + spreadWideningRisk;
        }
      }
    }

    return baseRisk;
  }

  /**
   * Calculate theta acceleration factor
   * @param {number} daysToExpiry - Days to expiry
   * @returns {number} Theta acceleration factor
   */
  calculateThetaAcceleration(daysToExpiry) {
    // Theta accelerates as expiry approaches
    // Use a non-linear function that increases sharply in the last few days

    if (daysToExpiry <= 0) {
      return 3.0; // Maximum acceleration on expiry day
    }

    if (daysToExpiry >= 30) {
      return 1.0; // No acceleration far from expiry
    }

    // Non-linear acceleration: 1.0 at 30 days, 3.0 at 0 days
    // Using a quadratic function for smooth acceleration
    const normalizedDays = daysToExpiry / 30;
    return 1.0 + (1.0 - normalizedDays) * (1.0 - normalizedDays) * 2.0;
  }

  /**
   * Calculate liquidity decay factor
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Liquidity decay factor
   */
  calculateLiquidityDecay(trade, snapshot) {
    const { strikes } = trade;
    const { options } = snapshot;

    let totalLiquidity = 0;
    let strikeCount = 0;

    for (const strike of strikes) {
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        totalLiquidity += option.liquidityScore;
        strikeCount++;
      }
    }

    if (strikeCount === 0) {
      return 2.0; // Maximum decay if no liquidity data
    }

    const avgLiquidity = totalLiquidity / strikeCount;

    // Non-linear liquidity decay: higher impact at lower liquidity levels
    if (avgLiquidity >= 80) {
      return 1.0; // No decay for high liquidity
    }

    if (avgLiquidity <= 20) {
      return 2.0; // Maximum decay for low liquidity
    }

    // Quadratic decay between 20 and 80
    const normalizedLiquidity = (avgLiquidity - 20) / 60;
    return 2.0 - normalizedLiquidity * normalizedLiquidity;
  }

  /**
   * Determine dominant risk factor
   * @param {number} baseRisk - Base risk
   * @param {number} thetaAcceleration - Theta acceleration factor
   * @param {number} liquidityDecay - Liquidity decay factor
   * @param {number} regimeMultiplier - Regime multiplier
   * @returns {string} Dominant risk factor
   */
  determineDominantRiskFactor(
    baseRisk,
    thetaAcceleration,
    liquidityDecay,
    regimeMultiplier
  ) {
    // Calculate the impact of each factor on the final risk
    const thetaImpact = baseRisk * (thetaAcceleration - 1.0);
    const liquidityImpact = baseRisk * (liquidityDecay - 1.0);
    const regimeImpact = baseRisk * (regimeMultiplier - 1.0);

    // Find the factor with the highest impact
    const impacts = [
      { factor: "theta", impact: thetaImpact },
      { factor: "liquidity", impact: liquidityImpact },
      { factor: "regime", impact: regimeImpact },
    ];

    impacts.sort((a, b) => b.impact - a.impact);

    return impacts[0].factor;
  }

  // ... rest of the methods remain the same but with updated return values

  /**
   * Calculate position cost
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Position cost
   */
  calculatePositionCost(trade, snapshot) {
    const { strikes, type, quantity } = trade;
    const { options } = snapshot;

    let totalCost = 0;

    if (type === "single") {
      // Single option
      const strike = strikes[0];
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        const midPrice = (option.bid + option.ask) / 2;
        totalCost = midPrice * quantity * 100; // 100 shares per contract
      }
    } else if (type === "spread") {
      // Spread
      for (const strike of strikes) {
        const option = options.find(
          (opt) => opt.strike === strike.strike && opt.type === strike.type
        );

        if (option) {
          const midPrice = (option.bid + option.ask) / 2;
          const multiplier = strike.action === "buy" ? 1 : -1;
          totalCost += multiplier * midPrice * quantity * 100;
        }
      }
    }

    return Math.abs(totalCost); // Return absolute value
  }

  /**
   * Calculate position size
   * @param {number} positionCost - Position cost
   * @param {number} expectedRisk - Expected risk
   * @returns {number} Position size (number of contracts)
   */
  calculatePositionSize(positionCost, expectedRisk) {
    // Calculate position size based on risk
    // This is a simplified implementation
    // In practice, you would consider portfolio size, risk tolerance, etc.

    // Base position size on 1% of portfolio risk
    const portfolioRisk = 10000; // Example portfolio risk amount
    const riskPerContract = expectedRisk;

    const maxContractsByRisk = Math.floor(portfolioRisk / riskPerContract);

    // Limit by position cost (max 2% of portfolio)
    const portfolioValue = 100000; // Example portfolio value
    const maxContractsByCost = Math.floor(
      (portfolioValue * this.maxPositionSize) / positionCost
    );

    // Return the minimum of the two
    return Math.min(maxContractsByRisk, maxContractsByCost, 10); // Cap at 10 contracts
  }

  /**
   * Calculate probability of success
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis result
   * @returns {number} Probability of success (0-1)
   */
  calculateProbabilityOfSuccess(trade, snapshot, confluence) {
    const { strikes, type } = trade;
    const { options } = snapshot;

    if (type === "single") {
      // For single options, probability is based on delta
      const strike = strikes[0];
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        return calculateProbability(option.delta, option.type);
      }
    } else if (type === "spread") {
      // For spreads, probability is more complex
      if (
        trade.spreadType === "creditCall" ||
        trade.spreadType === "creditPut"
      ) {
        // For credit spreads, probability is based on short strike
        const shortStrike = strikes.find((s) => s.action === "sell");
        if (shortStrike) {
          const shortOption = options.find(
            (opt) =>
              opt.strike === shortStrike.strike && opt.type === shortStrike.type
          );
          if (shortOption) {
            return calculateProbability(shortOption.delta, shortOption.type);
          }
        }
      } else if (
        trade.spreadType === "debitCall" ||
        trade.spreadType === "debitPut"
      ) {
        // For debit spreads, probability is based on long strike
        const longStrike = strikes.find((s) => s.action === "buy");
        if (longStrike) {
          const longOption = options.find(
            (opt) =>
              opt.strike === longStrike.strike && opt.type === longStrike.type
          );
          if (longOption) {
            return calculateProbability(longOption.delta, longOption.type);
          }
        }
      } else if (trade.spreadType === "ironCondor") {
        // For iron condors, probability is based on breakevens
        // This is a simplified calculation
        return 0.6; // Default 60% probability for iron condors
      }
    }

    // Default probability
    return 0.5;
  }

  /**
   * Calculate IV crush probability
   * @param {Object} snapshot - Market snapshot
   * @param {Object} regime - Current market regime
   * @returns {number} IV crush probability (0-1)
   */
  calculateIVCrushProbability(snapshot, regime) {
    let ivCrushProbability = 0.1; // Base probability

    // Adjust based on regime
    if (regime.type === "ivExhaustion") {
      ivCrushProbability = 0.7;
    } else if (regime.type === "highIVTrend") {
      ivCrushProbability = 0.4;
    } else if (regime.type === "expiryDistortion") {
      ivCrushProbability = 0.6;
    }

    // Adjust based on days to expiry
    const daysToExpiry = calculateDaysToExpiry(snapshot.expiry);
    if (daysToExpiry < 5) {
      ivCrushProbability += 0.2; // Higher IV crush risk close to expiry
    }

    return Math.min(1, ivCrushProbability);
  }

  /**
   * Calculate liquidity risk
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Liquidity risk (0-1)
   */
  calculateLiquidityRisk(trade, snapshot) {
    const { strikes } = trade;
    const { options } = snapshot;

    let totalLiquidity = 0;
    let strikeCount = 0;

    for (const strike of strikes) {
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        totalLiquidity += option.liquidityScore;
        strikeCount++;
      }
    }

    if (strikeCount === 0) {
      return 1; // Maximum risk
    }

    const avgLiquidity = totalLiquidity / strikeCount;

    // Convert liquidity to risk (inverse relationship)
    // Higher liquidity = lower risk
    return Math.max(0, 1 - avgLiquidity / 100);
  }

  /**
   * Calculate spread widening risk
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Spread widening risk (0-1)
   */
  calculateSpreadWideningRisk(trade, snapshot) {
    const { strikes } = trade;
    const { options } = snapshot;

    let totalSpreadWidth = 0;
    let strikeCount = 0;

    for (const strike of strikes) {
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        totalSpreadWidth += option.spread;
        strikeCount++;
      }
    }

    if (strikeCount === 0) {
      return 1; // Maximum risk
    }

    const avgSpreadWidth = totalSpreadWidth / strikeCount;

    // Convert spread width to risk
    // Wider spreads = higher risk
    return Math.min(1, avgSpreadWidth * 10); // Scale to 0-1
  }

  /**
   * Calculate expected reward
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} regime - Current market regime
   * @returns {number} Expected reward
   */
  async calculateExpectedReward(trade, snapshot, confluence, regime) {
    // This is a simplified implementation
    // In practice, you would use more sophisticated methods

    const { strikes, type } = trade;
    const { options } = snapshot;

    let expectedReward = 0;

    if (type === "single") {
      // Single option - potential reward depends on move magnitude
      const strike = strikes[0];
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        // Base potential reward
        const midPrice = (option.bid + option.ask) / 2;
        expectedReward = midPrice * 100 * 2; // Target 2x premium

        // Adjust for IV expansion probability
        const ivExpansionProbability = this.calculateIVExpansionProbability(
          snapshot,
          confluence,
          regime
        );
        expectedReward *= 1 + ivExpansionProbability;
      }
    } else if (type === "spread") {
      // Spread - max reward is defined by spread
      if (
        trade.spreadType === "creditCall" ||
        trade.spreadType === "creditPut"
      ) {
        // Credit spread - max reward is credit received
        expectedReward =
          this.calculatePositionCost(trade, snapshot) / trade.quantity;
      } else if (
        trade.spreadType === "debitCall" ||
        trade.spreadType === "debitPut"
      ) {
        // Debit spread - max reward is width of spread minus debit paid
        const longStrike = strikes.find((s) => s.action === "buy");
        const shortStrike = strikes.find((s) => s.action === "sell");

        if (longStrike && shortStrike) {
          expectedReward =
            Math.abs(
              parseFloat(longStrike.strike) - parseFloat(shortStrike.strike)
            ) * 100;
          expectedReward -=
            this.calculatePositionCost(trade, snapshot) / trade.quantity;
        }
      } else if (trade.spreadType === "ironCondor") {
        // Iron condor - max reward is total credit received
        expectedReward =
          this.calculatePositionCost(trade, snapshot) / trade.quantity;
      }
    }

    return expectedReward;
  }

  /**
   * Calculate IV expansion probability
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} regime - Current market regime
   * @returns {number} IV expansion probability (0-1)
   */
  calculateIVExpansionProbability(snapshot, confluence, regime) {
    let ivExpansionProbability = 0.1; // Base probability

    // Adjust based on regime
    if (regime.type === "compression") {
      ivExpansionProbability = 0.6;
    } else if (regime.type === "expansion") {
      ivExpansionProbability = 0.3; // Already expanding, less additional expansion expected
    }

    // Adjust based on confluence
    if (confluence.theories) {
      const ivExpansionTheory = confluence.theories.find(
        (t) => t.type === "ivExpansion"
      );
      if (ivExpansionTheory && ivExpansionTheory.score > 50) {
        ivExpansionProbability += 0.3;
      }
    }

    return Math.min(1, ivExpansionProbability);
  }
}

module.exports = new RiskRewardEngine();
