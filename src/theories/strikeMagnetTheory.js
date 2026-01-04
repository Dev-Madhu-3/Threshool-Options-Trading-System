// src/theories/strikeMagnetTheory.js
const { PrismaClient } = require("@prisma/client");
const { getHistoricalData } = require("../data/dataProvider");

const prisma = new PrismaClient();

/**
 * Strike Magnet Theory Module
 * Detects when certain strikes are acting as magnets for price
 */
class StrikeMagnetTheory {
  constructor() {
    this.name = "Strike Magnet Theory";
    this.type = "strikeMagnet";
    this.description =
      "Detects when certain strikes are acting as magnets for price";
  }

  /**
   * Analyze option chain data for strike magnet signals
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

      // Calculate strike magnet indicators
      const maxOIStrike = this.calculateMaxOIStrike(optionChain);
      const maxVolumeStrike = this.calculateMaxVolumeStrike(optionChain);
      const strikeMigration = this.calculateStrikeMigration(
        optionChain,
        historicalData
      );
      const gammaExposure = this.calculateGammaExposure(optionChain);

      // Calculate final score
      const score = this.calculateScore(
        maxOIStrike,
        maxVolumeStrike,
        strikeMigration,
        gammaExposure
      );

      // Generate explanation
      const explanation = this.generateExplanation(
        maxOIStrike,
        maxVolumeStrike,
        strikeMigration,
        gammaExposure,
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
      console.error("Error in Strike Magnet Theory:", error);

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
    // Strike Magnet Theory is valid in most regimes
    // Most effective in compression and expansion regimes
    if (regime.type === "compression" || regime.type === "expansion") {
      return true;
    }

    // Also valid in other regimes but with lower confidence
    return regime.confidence > 60;
  }

  /**
   * Calculate max OI strike indicator
   * @param {Object} currentData - Current option chain data
   * @returns {number} Max OI strike score (0-100)
   */
  calculateMaxOIStrike(currentData) {
    if (!currentData || !currentData.options || !currentData.spotPrice) {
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

    // Find strike with maximum OI
    let maxOI = 0;
    let maxOIStrike = 0;

    for (const strike in strikeOI) {
      if (strikeOI[strike] > maxOI) {
        maxOI = strikeOI[strike];
        maxOIStrike = parseFloat(strike);
      }
    }

    // Calculate distance from spot price
    const distance = Math.abs(maxOIStrike - currentData.spotPrice);
    const distancePercentage = (distance / currentData.spotPrice) * 100;

    // Calculate score based on distance (closer to spot = higher score)
    let score = 0;
    if (distancePercentage < 1) {
      score = 100;
    } else if (distancePercentage < 2) {
      score = 80;
    } else if (distancePercentage < 3) {
      score = 60;
    } else if (distancePercentage < 5) {
      score = 40;
    } else if (distancePercentage < 10) {
      score = 20;
    }

    return score;
  }

  /**
   * Calculate max volume strike indicator
   * @param {Object} currentData - Current option chain data
   * @returns {number} Max volume strike score (0-100)
   */
  calculateMaxVolumeStrike(currentData) {
    if (!currentData || !currentData.options || !currentData.spotPrice) {
      return 0;
    }

    // Group volume by strike
    const strikeVolume = {};
    for (const opt of currentData.options) {
      if (!strikeVolume[opt.strike]) {
        strikeVolume[opt.strike] = 0;
      }
      strikeVolume[opt.strike] += opt.volume;
    }

    // Find strike with maximum volume
    let maxVolume = 0;
    let maxVolumeStrike = 0;

    for (const strike in strikeVolume) {
      if (strikeVolume[strike] > maxVolume) {
        maxVolume = strikeVolume[strike];
        maxVolumeStrike = parseFloat(strike);
      }
    }

    // Calculate distance from spot price
    const distance = Math.abs(maxVolumeStrike - currentData.spotPrice);
    const distancePercentage = (distance / currentData.spotPrice) * 100;

    // Calculate score based on distance (closer to spot = higher score)
    let score = 0;
    if (distancePercentage < 1) {
      score = 100;
    } else if (distancePercentage < 2) {
      score = 80;
    } else if (distancePercentage < 3) {
      score = 60;
    } else if (distancePercentage < 5) {
      score = 40;
    } else if (distancePercentage < 10) {
      score = 20;
    }

    return score;
  }

  /**
   * Calculate strike migration indicator
   * @param {Object} currentData - Current option chain data
   * @param {Array} historicalData - Historical option chain data
   * @returns {number} Strike migration score (0-100)
   */
  calculateStrikeMigration(currentData, historicalData) {
    if (
      !currentData ||
      !currentData.options ||
      !historicalData ||
      historicalData.length === 0
    ) {
      return 0;
    }

    // Find current max OI strike
    const currentMaxOIStrike = this.findMaxOIStrike(currentData.options);

    // Find previous max OI strike
    const previousData = historicalData[historicalData.length - 1]; // Most recent historical data
    if (!previousData || !previousData.options) {
      return 0;
    }

    const previousMaxOIStrike = this.findMaxOIStrike(previousData.options);

    // Calculate migration
    const migration = Math.abs(currentMaxOIStrike - previousMaxOIStrike);

    // Calculate migration as percentage of spot price
    const spotPrice = currentData.spotPrice || 0;
    if (spotPrice === 0) {
      return 0;
    }

    const migrationPercentage = (migration / spotPrice) * 100;

    // Calculate score (higher migration = higher score)
    let score = 0;
    if (migrationPercentage > 5) {
      score = 100;
    } else if (migrationPercentage > 3) {
      score = 80;
    } else if (migrationPercentage > 2) {
      score = 60;
    } else if (migrationPercentage > 1) {
      score = 40;
    } else if (migrationPercentage > 0.5) {
      score = 20;
    }

    return score;
  }

  /**
   * Calculate gamma exposure indicator
   * @param {Object} currentData - Current option chain data
   * @returns {number} Gamma exposure score (0-100)
   */
  calculateGammaExposure(currentData) {
    if (!currentData || !currentData.options || !currentData.spotPrice) {
      return 0;
    }

    // Group gamma exposure by strike
    const strikeGamma = {};
    for (const opt of currentData.options) {
      if (!strikeGamma[opt.strike]) {
        strikeGamma[opt.strike] = 0;
      }

      // Gamma exposure = gamma * openInterest * 100 (assuming 100 shares per contract)
      const gammaExposure = opt.gamma * opt.openInterest * 100;

      // Add for calls, subtract for puts
      if (opt.type === "call") {
        strikeGamma[opt.strike] += gammaExposure;
      } else {
        strikeGamma[opt.strike] -= gammaExposure;
      }
    }

    // Find strike with maximum gamma exposure
    let maxGamma = 0;
    let maxGammaStrike = 0;

    for (const strike in strikeGamma) {
      const gammaValue = Math.abs(strikeGamma[strike]);
      if (gammaValue > maxGamma) {
        maxGamma = gammaValue;
        maxGammaStrike = parseFloat(strike);
      }
    }

    // Calculate distance from spot price
    const distance = Math.abs(maxGammaStrike - currentData.spotPrice);
    const distancePercentage = (distance / currentData.spotPrice) * 100;

    // Calculate score based on distance (closer to spot = higher score)
    let score = 0;
    if (distancePercentage < 1) {
      score = 100;
    } else if (distancePercentage < 2) {
      score = 80;
    } else if (distancePercentage < 3) {
      score = 60;
    } else if (distancePercentage < 5) {
      score = 40;
    } else if (distancePercentage < 10) {
      score = 20;
    }

    return score;
  }

  /**
   * Find strike with maximum OI
   * @param {Array} options - Array of option data
   * @returns {number} Strike with maximum OI
   */
  findMaxOIStrike(options) {
    if (!options || options.length === 0) {
      return 0;
    }

    // Group OI by strike
    const strikeOI = {};
    for (const opt of options) {
      if (!strikeOI[opt.strike]) {
        strikeOI[opt.strike] = 0;
      }
      strikeOI[opt.strike] += opt.openInterest;
    }

    // Find strike with maximum OI
    let maxOI = 0;
    let maxOIStrike = 0;

    for (const strike in strikeOI) {
      if (strikeOI[strike] > maxOI) {
        maxOI = strikeOI[strike];
        maxOIStrike = parseFloat(strike);
      }
    }

    return maxOIStrike;
  }

  /**
   * Calculate final theory score
   * @param {number} maxOIStrike - Max OI strike score
   * @param {number} maxVolumeStrike - Max volume strike score
   * @param {number} strikeMigration - Strike migration score
   * @param {number} gammaExposure - Gamma exposure score
   * @returns {number} Final score (0-100)
   */
  calculateScore(maxOIStrike, maxVolumeStrike, strikeMigration, gammaExposure) {
    // Weight the indicators
    const weights = {
      maxOIStrike: 0.3,
      maxVolumeStrike: 0.2,
      strikeMigration: 0.2,
      gammaExposure: 0.3,
    };

    // Calculate weighted score
    const score =
      maxOIStrike * weights.maxOIStrike +
      maxVolumeStrike * weights.maxVolumeStrike +
      strikeMigration * weights.strikeMigration +
      gammaExposure * weights.gammaExposure;

    // Cap at 100
    return Math.min(100, Math.max(0, score));
  }

  /**
   * Generate explanation for the theory score
   * @param {number} maxOIStrike - Max OI strike score
   * @param {number} maxVolumeStrike - Max volume strike score
   * @param {number} strikeMigration - Strike migration score
   * @param {number} gammaExposure - Gamma exposure score
   * @param {number} score - Final score
   * @returns {Object} Explanation object
   */
  generateExplanation(
    maxOIStrike,
    maxVolumeStrike,
    strikeMigration,
    gammaExposure,
    score
  ) {
    const explanation = {
      theory: this.name,
      score,
      indicators: {
        maxOIStrike: {
          value: maxOIStrike,
          description:
            maxOIStrike > 50
              ? "Max OI strike is close to spot price, acting as magnet"
              : "Max OI strike is not close to spot price",
        },
        maxVolumeStrike: {
          value: maxVolumeStrike,
          description:
            maxVolumeStrike > 50
              ? "Max volume strike is close to spot price, acting as magnet"
              : "Max volume strike is not close to spot price",
        },
        strikeMigration: {
          value: strikeMigration,
          description:
            strikeMigration > 50
              ? "Significant strike migration detected, indicating new magnet forming"
              : "No significant strike migration detected",
        },
        gammaExposure: {
          value: gammaExposure,
          description:
            gammaExposure > 50
              ? "High gamma exposure near spot price, creating magnet effect"
              : "Gamma exposure is not concentrated near spot price",
        },
      },
      conclusion:
        score > 70
          ? "Strong strike magnet effect detected"
          : score > 50
          ? "Moderate strike magnet effect detected"
          : "Weak strike magnet effect detected",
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

module.exports = new StrikeMagnetTheory();
