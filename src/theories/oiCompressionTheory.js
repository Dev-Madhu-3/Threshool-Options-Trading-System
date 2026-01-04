// src/theories/oiCompressionTheory.js
const { PrismaClient } = require("@prisma/client");
const { getHistoricalData } = require("../data/dataProvider");

const prisma = new PrismaClient();

/**
 * OI Compression Theory Module
 * Detects when open interest compression is likely to lead to a gamma burst
 */
class OICompressionTheory {
  constructor() {
    this.name = "OI Compression Theory";
    this.type = "oiCompression";
    this.description =
      "Detects when OI compression is likely to lead to a gamma burst";
  }

  /**
   * Analyze option chain data for OI compression signals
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

      // Calculate OI compression indicators
      const oiCompression = this.calculateOICompression(
        optionChain,
        historicalData
      );
      const gammaBuildup = this.calculateGammaBuildup(
        optionChain,
        historicalData
      );
      const strikeConcentration =
        this.calculateStrikeConcentration(optionChain);
      const liquiditySqueeze = this.calculateLiquiditySqueeze(
        optionChain,
        historicalData
      );

      // Calculate final score
      const score = this.calculateScore(
        oiCompression,
        gammaBuildup,
        strikeConcentration,
        liquiditySqueeze
      );

      // Generate explanation
      const explanation = this.generateExplanation(
        oiCompression,
        gammaBuildup,
        strikeConcentration,
        liquiditySqueeze,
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
      console.error("Error in OI Compression Theory:", error);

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
    // OI Compression Theory is most valid in compression regime
    // Also valid in high IV trend but with lower confidence
    if (regime.type === "compression") {
      return true;
    }

    if (regime.type === "highIVTrend" && regime.confidence > 70) {
      return true;
    }

    return false;
  }

  /**
   * Calculate OI compression indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} OI compression score (0-100)
   */
  calculateOICompression(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Calculate current total OI
    const currentOI = currentData.options.reduce(
      (sum, opt) => sum + opt.openInterest,
      0
    );

    // Calculate average OI over historical period
    let totalHistoricalOI = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        const oi = data.options.reduce((sum, opt) => sum + opt.openInterest, 0);
        totalHistoricalOI += oi;
        validDataPoints++;
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalOI = totalHistoricalOI / validDataPoints;

    // Calculate OI compression as percentage below average
    const oiCompression =
      ((avgHistoricalOI - currentOI) / avgHistoricalOI) * 100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, oiCompression));
  }

  /**
   * Calculate gamma buildup indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Gamma buildup score (0-100)
   */
  calculateGammaBuildup(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Calculate current net gamma
    let currentNetGamma = 0;
    for (const opt of currentData.options) {
      // Gamma exposure = gamma * openInterest * 100 (assuming 100 shares per contract)
      const gammaExposure = opt.gamma * opt.openInterest * 100;

      // Add for calls, subtract for puts
      if (opt.type === "call") {
        currentNetGamma += gammaExposure;
      } else {
        currentNetGamma -= gammaExposure;
      }
    }

    // Calculate average net gamma over historical period
    let totalHistoricalNetGamma = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        let netGamma = 0;
        for (const opt of data.options) {
          const gammaExposure = opt.gamma * opt.openInterest * 100;

          if (opt.type === "call") {
            netGamma += gammaExposure;
          } else {
            netGamma -= gammaExposure;
          }
        }

        totalHistoricalNetGamma += netGamma;
        validDataPoints++;
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalNetGamma = totalHistoricalNetGamma / validDataPoints;

    // Calculate gamma buildup as percentage above average
    const gammaBuildup =
      ((currentNetGamma - avgHistoricalNetGamma) /
        Math.abs(avgHistoricalNetGamma)) *
      100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, gammaBuildup));
  }

  /**
   * Calculate strike concentration indicator
   * @param {Object} currentData - Current option chain data
   * @returns {number} Strike concentration score (0-100)
   */
  calculateStrikeConcentration(currentData) {
    if (!currentData || !currentData.options) {
      return 0;
    }

    // Group OI by strike
    const strikeOI = {};
    for (const opt of currentData.options) {
      if (!strikeOI[opt.strike]) {
        strikeOI[opt.strike] = 0;
      }
      strikeOI[opt.strike] += opt.openInterest;
    }

    // Calculate concentration (Herfindahl-Hirschman Index)
    const totalOI = Object.values(strikeOI).reduce((sum, oi) => sum + oi, 0);
    if (totalOI === 0) {
      return 0;
    }

    const shares = Object.values(strikeOI).map((oi) => oi / totalOI);
    const hhi = shares.reduce((sum, share) => sum + share * share, 0);

    // Convert to score (0-100)
    // HHI ranges from 1/n (perfectly distributed) to 1 (perfectly concentrated)
    // We'll scale it to 0-100
    return hhi * 100;
  }

  /**
   * Calculate liquidity squeeze indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Liquidity squeeze score (0-100)
   */
  calculateLiquiditySqueeze(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Calculate current average liquidity
    const currentAvgLiquidity =
      currentData.options.reduce((sum, opt) => sum + opt.liquidity, 0) /
      currentData.options.length;

    // Calculate average liquidity over historical period
    let totalHistoricalLiquidity = 0;
    let validDataPoints = 0;

    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        const avgLiquidity =
          data.options.reduce((sum, opt) => sum + opt.liquidity, 0) /
          data.options.length;
        totalHistoricalLiquidity += avgLiquidity;
        validDataPoints++;
      }
    }

    if (validDataPoints === 0) {
      return 0;
    }

    const avgHistoricalLiquidity = totalHistoricalLiquidity / validDataPoints;

    // Calculate liquidity squeeze as percentage below average
    const liquiditySqueeze =
      ((avgHistoricalLiquidity - currentAvgLiquidity) /
        avgHistoricalLiquidity) *
      100;

    // Convert to score (0-100)
    return Math.min(100, Math.max(0, liquiditySqueeze));
  }

  /**
   * Calculate final theory score
   * @param {number} oiCompression - OI compression score
   * @param {number} gammaBuildup - Gamma buildup score
   * @param {number} strikeConcentration - Strike concentration score
   * @param {number} liquiditySqueeze - Liquidity squeeze score
   * @returns {number} Final score (0-100)
   */
  calculateScore(
    oiCompression,
    gammaBuildup,
    strikeConcentration,
    liquiditySqueeze
  ) {
    // Weight the indicators
    const weights = {
      oiCompression: 0.3,
      gammaBuildup: 0.3,
      strikeConcentration: 0.2,
      liquiditySqueeze: 0.2,
    };

    // Calculate weighted score
    const score =
      oiCompression * weights.oiCompression +
      gammaBuildup * weights.gammaBuildup +
      strikeConcentration * weights.strikeConcentration +
      liquiditySqueeze * weights.liquiditySqueeze;

    // Cap at 100
    return Math.min(100, Math.max(0, score));
  }

  /**
   * Generate explanation for the theory score
   * @param {number} oiCompression - OI compression score
   * @param {number} gammaBuildup - Gamma buildup score
   * @param {number} strikeConcentration - Strike concentration score
   * @param {number} liquiditySqueeze - Liquidity squeeze score
   * @param {number} score - Final score
   * @returns {Object} Explanation object
   */
  generateExplanation(
    oiCompression,
    gammaBuildup,
    strikeConcentration,
    liquiditySqueeze,
    score
  ) {
    const explanation = {
      theory: this.name,
      score,
      indicators: {
        oiCompression: {
          value: oiCompression,
          description:
            oiCompression > 50
              ? "OI is compressed, indicating potential for gamma burst"
              : "OI is not significantly compressed",
        },
        gammaBuildup: {
          value: gammaBuildup,
          description:
            gammaBuildup > 50
              ? "Gamma is building up, suggesting potential for explosive move"
              : "Gamma is not showing significant buildup",
        },
        strikeConcentration: {
          value: strikeConcentration,
          description:
            strikeConcentration > 50
              ? "OI is concentrated at specific strikes, increasing gamma effect"
              : "OI is not significantly concentrated",
        },
        liquiditySqueeze: {
          value: liquiditySqueeze,
          description:
            liquiditySqueeze > 50
              ? "Liquidity is squeezing, indicating potential for sharp move"
              : "Liquidity is not showing significant squeeze",
        },
      },
      conclusion:
        score > 70
          ? "Strong signal for gamma burst"
          : score > 50
          ? "Moderate signal for gamma burst"
          : "Weak signal for gamma burst",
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

module.exports = new OICompressionTheory();
