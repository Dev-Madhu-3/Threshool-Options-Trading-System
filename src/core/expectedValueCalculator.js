// src/core/expectedValueCalculator.js

/**
 * Expected Value Calculator with Range Estimation
 * Calculates EV range to avoid tail risk
 */
class ExpectedValueCalculator {
  constructor() {
    this.confidenceLevels = {
      LOW: 0.1, // 10th percentile
      MID: 0.5, // 50th percentile (median)
      HIGH: 0.9, // 90th percentile
    };
  }

  /**
   * Calculate expected value range for a trade
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis
   * @param {Object} regime - Current regime
   * @returns {Object} EV range and recommendation
   */
  async calculateEVRange(trade, snapshot, confluence, regime) {
    try {
      // Calculate base EV
      const baseEV = await this.calculateBaseEV(
        trade,
        snapshot,
        confluence,
        regime
      );

      // Calculate EV at different confidence levels
      const evLow = await this.calculateEVAtConfidence(
        trade,
        snapshot,
        confluence,
        regime,
        this.confidenceLevels.LOW
      );
      const evMid = await this.calculateEVAtConfidence(
        trade,
        snapshot,
        confluence,
        regime,
        this.confidenceLevels.MID
      );
      const evHigh = await this.calculateEVAtConfidence(
        trade,
        snapshot,
        confluence,
        regime,
        this.confidenceLevels.HIGH
      );

      // Create EV range
      const evRange = [evLow, evMid, evHigh];

      // Determine recommendation
      const recommendation = this.getRecommendation(evRange, trade);

      return {
        evRange,
        baseEV,
        recommendation,
        tailRisk: this.assessTailRisk(evRange),
        distribution: this.estimateDistribution(evRange),
      };
    } catch (error) {
      console.error("Error calculating EV range:", error);
      return {
        error: error.message,
      };
    }
  }

  /**
   * Calculate base expected value
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis
   * @param {Object} regime - Current regime
   * @returns {number} Base expected value
   */
  async calculateBaseEV(trade, snapshot, confluence, regime) {
    // Get probability of success
    const probability = this.calculateProbabilityOfSuccess(
      trade,
      snapshot,
      confluence
    );

    // Calculate potential reward and risk
    const potentialReward = this.calculatePotentialReward(trade, snapshot);
    const potentialRisk = this.calculatePotentialRisk(trade, snapshot, regime);

    // Calculate EV
    const ev =
      probability * potentialReward - (1 - probability) * potentialRisk;

    return ev;
  }

  /**
   * Calculate EV at a specific confidence level
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis
   * @param {Object} regime - Current regime
   * @param {number} confidenceLevel - Confidence level (0-1)
   * @returns {number} EV at confidence level
   */
  async calculateEVAtConfidence(
    trade,
    snapshot,
    confluence,
    regime,
    confidenceLevel
  ) {
    // Adjust probability based on confidence level
    const baseProbability = this.calculateProbabilityOfSuccess(
      trade,
      snapshot,
      confluence
    );
    const adjustedProbability = this.adjustProbabilityForConfidence(
      baseProbability,
      confidenceLevel
    );

    // Adjust reward and risk based on confidence level
    const potentialReward = this.calculatePotentialReward(trade, snapshot);
    const potentialRisk = this.calculatePotentialRisk(trade, snapshot, regime);

    const adjustedReward = this.adjustRewardForConfidence(
      potentialReward,
      confidenceLevel
    );
    const adjustedRisk = this.adjustRiskForConfidence(
      potentialRisk,
      confidenceLevel
    );

    // Calculate EV
    const ev =
      adjustedProbability * adjustedReward -
      (1 - adjustedProbability) * adjustedRisk;

    return ev;
  }

  /**
   * Adjust probability for confidence level
   * @param {number} baseProbability - Base probability
   * @param {number} confidenceLevel - Confidence level
   * @returns {number} Adjusted probability
   */
  adjustProbabilityForConfidence(baseProbability, confidenceLevel) {
    // Lower confidence = lower probability
    // Higher confidence = higher probability

    if (confidenceLevel < 0.5) {
      // Below median, reduce probability
      return baseProbability * (0.5 + confidenceLevel);
    } else {
      // Above median, increase probability
      return baseProbability * (0.5 + confidenceLevel * 0.5);
    }
  }

  /**
   * Adjust reward for confidence level
   * @param {number} baseReward - Base reward
   * @param {number} confidenceLevel - Confidence level
   * @returns {number} Adjusted reward
   */
  adjustRewardForConfidence(baseReward, confidenceLevel) {
    // Lower confidence = lower reward
    // Higher confidence = higher reward

    return baseReward * (0.7 + confidenceLevel * 0.6); // Range: 0.7x to 1.3x
  }

  /**
   * Adjust risk for confidence level
   * @param {number} baseRisk - Base risk
   * @param {number} confidenceLevel - Confidence level
   * @returns {number} Adjusted risk
   */
  adjustRiskForConfidence(baseRisk, confidenceLevel) {
    // Lower confidence = higher risk
    // Higher confidence = lower risk

    return baseRisk * (1.5 - confidenceLevel * 0.5); // Range: 1.5x to 1.0x
  }

  /**
   * Get recommendation based on EV range
   * @param {Array} evRange - EV range [low, mid, high]
   * @param {Object} trade - Trade object
   * @returns {Object} Recommendation
   */
  getRecommendation(evRange, trade) {
    const [evLow, evMid, evHigh] = evRange;
    const acceptableLoss = trade.quantity * 100; // Example: $100 per contract

    // Check if low end of EV range is acceptable
    if (evLow < -acceptableLoss) {
      return {
        action: "REJECT",
        reason: `Tail risk too high: EV_low (${evLow.toFixed(
          2
        )}) < -acceptable_loss (${-acceptableLoss})`,
      };
    }

    // Check if mid EV is positive
    if (evMid <= 0) {
      return {
        action: "REJECT",
        reason: `Expected value not positive: EV_mid (${evMid.toFixed(
          2
        )}) <= 0`,
      };
    }

    // Check if EV range is too wide (high uncertainty)
    const evRangeWidth = evHigh - evLow;
    const evRangeRatio = evRangeWidth / Math.abs(evMid);

    if (evRangeRatio > 2.0) {
      return {
        action: "CAUTION",
        reason: `High uncertainty: EV range width (${evRangeWidth.toFixed(
          2
        )}) is ${evRangeRatio.toFixed(1)}x the mid EV`,
      };
    }

    // If we get here, the trade is acceptable
    return {
      action: "ACCEPT",
      reason: `Positive expected value with acceptable tail risk: EV [${evLow.toFixed(
        2
      )}, ${evMid.toFixed(2)}, ${evHigh.toFixed(2)}]`,
    };
  }

  /**
   * Assess tail risk
   * @param {Array} evRange - EV range [low, mid, high]
   * @returns {Object} Tail risk assessment
   */
  assessTailRisk(evRange) {
    const [evLow, evMid, evHigh] = evRange;

    // Calculate skewness (asymmetry)
    const skewness = (evHigh + evLow - 2 * evMid) / (evHigh - evLow);

    // Calculate kurtosis (tail heaviness)
    const kurtosis = (evHigh - evLow) / Math.abs(evMid);

    // Assess tail risk level
    let tailRiskLevel = "LOW";
    if (Math.abs(evLow) > evMid * 2) {
      tailRiskLevel = "HIGH";
    } else if (Math.abs(evLow) > evMid) {
      tailRiskLevel = "MEDIUM";
    }

    return {
      level: tailRiskLevel,
      skewness,
      kurtosis,
      downsidePotential: Math.abs(evLow),
      upsidePotential: evHigh,
    };
  }

  /**
   * Estimate distribution type
   * @param {Array} evRange - EV range [low, mid, high]
   * @returns {string} Distribution type
   */
  estimateDistribution(evRange) {
    const [evLow, evMid, evHigh] = evRange;

    // Calculate asymmetry
    const asymmetry = evHigh - evMid - (evMid - evLow);

    // Estimate distribution based on asymmetry
    if (Math.abs(asymmetry) < evMid * 0.1) {
      return "NORMAL";
    } else if (asymmetry > 0) {
      return "RIGHT_SKEWED"; // Positive skew
    } else {
      return "LEFT_SKEWED"; // Negative skew
    }
  }

  /**
   * Calculate probability of success
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} confluence - Confluence analysis
   * @returns {number} Probability of success (0-1)
   */
  calculateProbabilityOfSuccess(trade, snapshot, confluence) {
    // Base probability from confluence score
    let probability = confluence.score / 100;

    // Adjust based on regime
    if (confluence.regime === "compression") {
      probability *= 1.1; // Higher probability in compression
    } else if (confluence.regime === "expansion") {
      probability *= 0.9; // Lower probability in expansion
    }

    // Ensure probability is in valid range
    return Math.max(0.1, Math.min(0.9, probability));
  }

  /**
   * Calculate potential reward
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @returns {number} Potential reward
   */
  calculatePotentialReward(trade, snapshot) {
    // This is a simplified implementation
    // In practice, you would use more sophisticated methods

    if (trade.type === "single") {
      // Single option - potential reward depends on move magnitude
      const strike = trade.strikes[0];
      const option = snapshot.options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        const midPrice = (option.bid + option.ask) / 2;
        return midPrice * 100 * 2; // Target 2x premium
      }
    }

    return 0;
  }

  /**
   * Calculate potential risk
   * @param {Object} trade - Trade object
   * @param {Object} snapshot - Market snapshot
   * @param {Object} regime - Current regime
   * @returns {number} Potential risk
   */
  calculatePotentialRisk(trade, snapshot, regime) {
    // This is a simplified implementation
    // In practice, you would use more sophisticated methods

    if (trade.type === "single") {
      // Single option - max loss is premium paid
      const strike = trade.strikes[0];
      const option = snapshot.options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        const midPrice = (option.bid + option.ask) / 2;
        let risk = midPrice * 100;

        // Adjust for regime
        if (regime.type === "ivExhaustion") {
          risk *= 1.5; // Higher risk in IV exhaustion
        }

        return risk;
      }
    }

    return 0;
  }
}

module.exports = new ExpectedValueCalculator();
