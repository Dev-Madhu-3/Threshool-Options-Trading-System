// src/theories/premiumAbsorptionTheory.js
const { PrismaClient } = require("@prisma/client");
const { getHistoricalData } = require("../data/dataProvider");

const prisma = new PrismaClient();

/**
 * Premium Absorption Theory Module
 * Detects when premium absorption is occurring, indicating directional bias
 */
class PremiumAbsorptionTheory {
  constructor() {
    this.name = "Premium Absorption Theory";
    this.type = "premiumAbsorption";
    this.description =
      "Detects when premium absorption is occurring, indicating directional bias";
  }

  /**
   * Analyze option chain data for premium absorption signals
   * @param {Object} optionChain - Option chain data
   * @param {Object} regime - Current market regime
   * @returns {Object} Analysis result with score and explanation
   */
  async analyze(optionChain, regime) {
    try {
      // Check if theory is valid for current regime
      if (!this.isValidForRegime(regime)) {
        return {
          score: 0,
          isValid: false,
          explanation: {
            reason: "Theory not valid for current regime",
            regime: regime.type,
            confidence: regime.confidence,
          },
        };
      }

      // Get historical data
      const historicalData = await getHistoricalData(optionChain.symbol, 30);

      // Calculate premium absorption indicators
      const callPremiumAbsorption = this.calculateCallPremiumAbsorption(
        optionChain,
        historicalData
      );
      const putPremiumAbsorption = this.calculatePutPremiumAbsorption(
        optionChain,
        historicalData
      );
      const volumeOIImbalance = this.calculateVolumeOIImbalance(optionChain);
      const bidAskCompression = this.calculateBidAskCompression(
        optionChain,
        historicalData
      );

      // Calculate final score
      const score = this.calculateScore(
        callPremiumAbsorption,
        putPremiumAbsorption,
        volumeOIImbalance,
        bidAskCompression
      );

      // Generate explanation
      const explanation = this.generateExplanation(
        callPremiumAbsorption,
        putPremiumAbsorption,
        volumeOIImbalance,
        bidAskCompression,
        score
      );

      // Store theory score
      await this.storeTheoryScore(optionChain.symbol, score, true, explanation);

      return {
        score,
        isValid: true,
        explanation,
      };
    } catch (error) {
      console.error("Error in Premium Absorption Theory:", error);

      // Store error result
      await this.storeTheoryScore(optionChain.symbol, 0, false, {
        reason: "Error in analysis",
        error: error.message,
      });

      return {
        score: 0,
        isValid: false,
        explanation: {
          reason: "Error in analysis",
          error: error.message,
        },
      };
    }
  }

  /**
   * Check if theory is valid for current regime
   * @param {Object} regime - Current market regime
   * @returns {boolean} True if theory is valid for regime
   */
  isValidForRegime(regime) {
    // Premium Absorption Theory is valid in most regimes except expiry distortion
    if (regime.type === "expiryDistortion") {
      return false;
    }

    return true;
  }

  /**
   * Calculate call premium absorption indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Call premium absorption score (0-100)
   */
  calculateCallPremiumAbsorption(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Filter for call options
    const calls = currentData.options.filter((opt) => opt.type === "call");

    if (calls.length === 0) {
      return 0;
    }

    // Calculate current call premium (mid price * volume)
    const currentCallPremium = calls.reduce(
      (sum, opt) => sum + ((opt.bid + opt.ask) / 2) * opt.volume,
      0
    );

    // Calculate average call premium over historical period
    let totalHistoricalCallPremium = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        const historicalCalls = data.options.filter(
          (opt) => opt.type === "call"
        );

        if (historicalCalls.length > 0) {
          const callPremium = historicalCalls.reduce(
            (sum, opt) => sum + ((opt.bid + opt.ask) / 2) * opt.volume,
            0
          );
          totalHistoricalCallPremium += callPremium;
          validDataPoints++;
        }
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalCallPremium =
      totalHistoricalCallPremium / validDataPoints;

    // Calculate call premium absorption as percentage above average
    const callPremiumAbsorption =
      ((currentCallPremium - avgHistoricalCallPremium) /
        avgHistoricalCallPremium) *
      100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, callPremiumAbsorption));
  }

  /**
   * Calculate put premium absorption indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Put premium absorption score (0-100)
   */
  calculatePutPremiumAbsorption(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Filter for put options
    const puts = currentData.options.filter((opt) => opt.type === "put");

    if (puts.length === 0) {
      return 0;
    }

    // Calculate current put premium (mid price * volume)
    const currentPutPremium = puts.reduce(
      (sum, opt) => sum + ((opt.bid + opt.ask) / 2) * opt.volume,
      0
    );

    // Calculate average put premium over historical period
    let totalHistoricalPutPremium = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        const historicalPuts = data.options.filter((opt) => opt.type === "put");

        if (historicalPuts.length > 0) {
          const putPremium = historicalPuts.reduce(
            (sum, opt) => sum + ((opt.bid + opt.ask) / 2) * opt.volume,
            0
          );
          totalHistoricalPutPremium += putPremium;
          validDataPoints++;
        }
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalPutPremium = totalHistoricalPutPremium / validDataPoints;

    // Calculate put premium absorption as percentage above average
    const putPremiumAbsorption =
      ((currentPutPremium - avgHistoricalPutPremium) /
        avgHistoricalPutPremium) *
      100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, putPremiumAbsorption));
  }

  /**
   * Calculate volume-OI imbalance indicator
   * @param {Object} currentData - Current option chain data
   * @returns {number} Volume-OI imbalance score (0-100)
   */
  calculateVolumeOIImbalance(currentData) {
    if (!currentData || !currentData.options) {
      return 0;
    }

    // Separate calls and puts
    const calls = currentData.options.filter((opt) => opt.type === "call");
    const puts = currentData.options.filter((opt) => opt.type === "put");

    if (calls.length === 0 || puts.length === 0) {
      return 0;
    }

    // Calculate total volume and OI for calls and puts
    const callVolume = calls.reduce((sum, opt) => sum + opt.volume, 0);
    const callOI = calls.reduce((sum, opt) => sum + opt.openInterest, 0);
    const putVolume = puts.reduce((sum, opt) => sum + opt.volume, 0);
    const putOI = puts.reduce((sum, opt) => sum + opt.openInterest, 0);

    // Calculate volume-OI ratios
    const callVolumeOIRatio = callOI > 0 ? callVolume / callOI : 0;
    const putVolumeOIRatio = putOI > 0 ? putVolume / putOI : 0;

    // Calculate imbalance
    const imbalance = Math.abs(callVolumeOIRatio - putVolumeOIRatio);

    // Convert to score (0-100)
    return Math.min(100, imbalance * 1000); // Scale up to make meaningful
  }

  /**
   * Calculate bid-ask compression indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Bid-ask compression score (0-100)
   */
  calculateBidAskCompression(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Calculate current average bid-ask spread
    const currentAvgSpread =
      currentData.options.reduce((sum, opt) => sum + (opt.ask - opt.bid), 0) /
      currentData.options.length;

    // Calculate average bid-ask spread over historical period
    let totalHistoricalSpread = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        const avgSpread =
          data.options.reduce((sum, opt) => sum + (opt.ask - opt.bid), 0) /
          data.options.length;
        totalHistoricalSpread += avgSpread;
        validDataPoints++;
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalSpread = totalHistoricalSpread / validDataPoints;

    // Calculate bid-ask compression as percentage below average
    const bidAskCompression =
      ((avgHistoricalSpread - currentAvgSpread) / avgHistoricalSpread) * 100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, bidAskCompression));
  }

  /**
   * Calculate final theory score
   * @param {number} callPremiumAbsorption - Call premium absorption score
   * @param {number} putPremiumAbsorption - Put premium absorption score
   * @param {number} volumeOIImbalance - Volume-OI imbalance score
   * @param {number} bidAskCompression - Bid-ask compression score
   * @returns {number} Final score (0-100)
   */
  calculateScore(
    callPremiumAbsorption,
    putPremiumAbsorption,
    volumeOIImbalance,
    bidAskCompression
  ) {
    // Weight the indicators
    const weights = {
      callPremiumAbsorption: 0.3,
      putPremiumAbsorption: 0.3,
      volumeOIImbalance: 0.2,
      bidAskCompression: 0.2,
    };

    // Calculate weighted score
    const score =
      callPremiumAbsorption * weights.callPremiumAbsorption +
      putPremiumAbsorption * weights.putPremiumAbsorption +
      volumeOIImbalance * weights.volumeOIImbalance +
      bidAskCompression * weights.bidAskCompression;

    // Cap at 100
    return Math.min(100, Math.max(0, score));
  }

  /**
   * Generate explanation for the theory score
   * @param {number} callPremiumAbsorption - Call premium absorption score
   * @param {number} putPremiumAbsorption - Put premium absorption score
   * @param {number} volumeOIImbalance - Volume-OI imbalance score
   * @param {number} bidAskCompression - Bid-ask compression score
   * @param {number} score - Final score
   * @returns {Object} Explanation object
   */
  generateExplanation(
    callPremiumAbsorption,
    putPremiumAbsorption,
    volumeOIImbalance,
    bidAskCompression,
    score
  ) {
    // Determine directional bias
    let bias = "neutral";
    if (callPremiumAbsorption > putPremiumAbsorption + 20) {
      bias = "bullish";
    } else if (putPremiumAbsorption > callPremiumAbsorption + 20) {
      bias = "bearish";
    }

    const explanation = {
      theory: this.name,
      score,
      directionalBias: bias,
      indicators: {
        callPremiumAbsorption: {
          value: callPremiumAbsorption,
          description:
            callPremiumAbsorption > 50
              ? "Call premium is being absorbed, suggesting bullish bias"
              : "Call premium is not showing significant absorption",
        },
        putPremiumAbsorption: {
          value: putPremiumAbsorption,
          description:
            putPremiumAbsorption > 50
              ? "Put premium is being absorbed, suggesting bearish bias"
              : "Put premium is not showing significant absorption",
        },
        volumeOIImbalance: {
          value: volumeOIImbalance,
          description:
            volumeOIImbalance > 50
              ? "Volume-OI imbalance indicates directional bias"
              : "Volume-OI is balanced",
        },
        bidAskCompression: {
          value: bidAskCompression,
          description:
            bidAskCompression > 50
              ? "Bid-ask spread is compressing, indicating premium absorption"
              : "Bid-ask spread is not showing significant compression",
        },
      },
      conclusion:
        score > 70
          ? `Strong signal for premium absorption with ${bias} bias`
          : score > 50
          ? `Moderate signal for premium absorption with ${bias} bias`
          : `Weak signal for premium absorption with ${bias} bias`,
    };

    return explanation;
  }

  /**
   * Store theory score in database
   * @param {string} symbol - Symbol
   * @param {number} score - Theory score
   * @param {boolean} isValid - Whether the theory is valid
   * @param {Object} explanation - Theory explanation
   */
  async storeTheoryScore(symbol, score, isValid, explanation) {
    try {
      await prisma.theoryScore.create({
        data: {
          symbol,
          timestamp: new Date(),
          theoryType: this.type,
          score,
          isValid,
          explanation,
        },
      });
    } catch (error) {
      console.error("Error storing theory score:", error);
    }
  }
}

module.exports = new PremiumAbsorptionTheory();
