// src/theories/ivExpansionTheory.js (updated with intent discrimination)
const { PrismaClient } = require("@prisma/client");
const temporalBuffer = require("../core/temporalBuffer");
const thresholds = require("../config/thresholds");
const intentClassifier = require("../core/intentClassifier");

const prisma = new PrismaClient();

/**
 * IV Expansion Theory with Intent Discrimination
 * Classifies behavior as POSITION_BUILDING, HEDGING, UNWINDING, or NOISE
 */
class IVExpansionTheory {
  constructor() {
    this.name = "IV Expansion Theory";
    this.type = "ivExpansion";
    this.description =
      "Detects conditions where implied volatility is likely to expand";

    // Intent classification thresholds
    this.intentThresholds = {
      positionBuilding: {
        volumeOIConsistency: 0.8,
        ivVolumeCorrelation: 0.6,
        spreadStability: 0.7,
      },
      hedging: {
        putCallRatio: 1.5, // Puts significantly more than calls
        ivSkewDirection: "positive", // Put IV higher than call IV
      },
      unwinding: {
        volumeOIRatio: 2.0, // Volume much higher than OI
        spreadWidening: 0.3,
      },
    };
  }

  /**
   * Analyze option chain data for IV expansion signals with intent discrimination
   * @param {Object} snapshot - Market snapshot
   * @param {Object} regime - Current market regime
   * @returns {Object} Analysis result with score, validity, and intent
   */
  async analyze(snapshot, regime) {
    try {
      // Check if theory is valid for current regime
      if (!this.isValidForRegime(regime)) {
        return {
          score: 0,
          valid: false,
          persistenceStrength: 0,
          intent: "UNKNOWN",
          explanation: {
            reason: "Theory not valid for current regime",
            regime: regime.type,
            confidence: regime.confidence,
          },
        };
      }

      const { symbol, options, underlyingPrice } = snapshot;

      // Find ATM strike for analysis
      const atmStrike = this.findATMStrike(options, underlyingPrice);
      if (!atmStrike) {
        return {
          score: 0,
          valid: false,
          persistenceStrength: 0,
          intent: "UNKNOWN",
          explanation: {
            reason: "Could not find ATM strike for analysis",
          },
        };
      }

      // Analyze ATM CE option
      const atmCE = options.find(
        (opt) => opt.strike === atmStrike.strike && opt.type === "CE"
      );
      if (!atmCE) {
        return {
          score: 0,
          valid: false,
          persistenceStrength: 0,
          intent: "UNKNOWN",
          explanation: {
            reason: "Could not find ATM CE option for analysis",
          },
        };
      }

      // Check temporal persistence
      const persistenceResult = this.checkTemporalPersistence(
        symbol,
        atmStrike.strike,
        "CE"
      );

      if (!persistenceResult.isValid) {
        return {
          score: 0,
          valid: false,
          persistenceStrength: persistenceResult.strength,
          intent: "UNKNOWN",
          explanation: {
            reason: "Insufficient temporal persistence",
            details: persistenceResult.details,
          },
        };
      }

      // Classify intent
      const intent = this.classifyIntent(snapshot, atmStrike.strike);

      // Downgrade or invalidate based on intent
      if (intent === "HEDGING" || intent === "UNWINDING") {
        return {
          score: 0,
          valid: false,
          persistenceStrength: persistenceResult.strength,
          intent,
          explanation: {
            reason: `Signal classified as ${intent}, not position building`,
            intentDetails: this.getIntentDetails(
              snapshot,
              atmStrike.strike,
              intent
            ),
          },
        };
      }

      // Calculate IV percentile
      const ivPercentile = await this.calculateIVPercentile(snapshot);

      // Calculate final score
      const score = this.calculateScore(
        persistenceResult.ivRoc,
        persistenceResult.volumeConfirmation,
        persistenceResult.oiStability,
        ivPercentile
      );

      // Generate explanation
      const explanation = this.generateExplanation(
        persistenceResult,
        ivPercentile,
        score,
        intent
      );

      // Store theory score
      await this.storeTheoryScore(
        symbol,
        score,
        true,
        explanation,
        snapshot.id,
        intent
      );

      return {
        score,
        valid: true,
        persistenceStrength: persistenceResult.strength,
        intent,
        explanation,
      };
    } catch (error) {
      console.error("Error in IV Expansion Theory:", error);

      // Store error result
      await this.storeTheoryScore(
        snapshot.symbol,
        0,
        false,
        {
          reason: "Error in analysis",
          error: error.message,
        },
        snapshot.id,
        "ERROR"
      );

      return {
        score: 0,
        valid: false,
        persistenceStrength: 0,
        intent: "ERROR",
        explanation: {
          reason: "Error in analysis",
          error: error.message,
        },
      };
    }
  }

  /**
   * Classify the intent behind the market behavior
   * @param {Object} snapshot - Market snapshot
   * @param {string} strike - Strike price
   * @returns {string} Intent classification
   */
  classifyIntent(snapshot, strike) {
    const { options } = snapshot;

    // Get CE and PE options for the strike
    const ceOption = options.find(
      (opt) => opt.strike === strike && opt.type === "CE"
    );
    const peOption = options.find(
      (opt) => opt.strike === strike && opt.type === "PE"
    );

    if (!ceOption || !peOption) {
      return "UNKNOWN";
    }

    // Calculate metrics for intent classification
    const volumeOIConsistency = this.calculateVolumeOIConsistency(
      ceOption,
      peOption
    );
    const ivVolumeCorrelation = this.calculateIVVolumeCorrelation(ceOption);
    const spreadStability = this.calculateSpreadStability(ceOption);
    const putCallRatio = peOption.volume / ceOption.volume;
    const ivSkewDirection =
      peOption.impliedVol > ceOption.impliedVol ? "positive" : "negative";
    const volumeOIRatio = ceOption.volume / ceOption.openInterest;
    const spreadWidening = (ceOption.ask - ceOption.bid) / ceOption.bid;

    // Check for position building intent
    if (
      volumeOIConsistency >
        this.intentThresholds.positionBuilding.volumeOIConsistency &&
      ivVolumeCorrelation >
        this.intentThresholds.positionBuilding.ivVolumeCorrelation &&
      spreadStability > this.intentThresholds.positionBuilding.spreadStability
    ) {
      return "POSITION_BUILDING";
    }

    // Check for hedging intent
    if (
      putCallRatio > this.intentThresholds.hedging.putCallRatio &&
      ivSkewDirection === this.intentThresholds.hedging.ivSkewDirection
    ) {
      return "HEDGING";
    }

    // Check for unwinding intent
    if (
      volumeOIRatio > this.intentThresholds.unwinding.volumeOIRatio &&
      spreadWidening > this.intentThresholds.unwinding.spreadWidening
    ) {
      return "UNWINDING";
    }

    // Default to noise
    return "NOISE";
  }

  /**
   * Calculate volume-OI consistency
   * @param {Object} ceOption - CE option
   * @param {Object} peOption - PE option
   * @returns {number} Volume-OI consistency score (0-1)
   */
  calculateVolumeOIConsistency(ceOption, peOption) {
    // Calculate volume-OI ratio for both options
    const ceVolumeOI =
      ceOption.openInterest > 0 ? ceOption.volume / ceOption.openInterest : 0;
    const peVolumeOI =
      peOption.openInterest > 0 ? peOption.volume / peOption.openInterest : 0;

    // Calculate consistency (how similar the ratios are)
    const maxRatio = Math.max(ceVolumeOI, peVolumeOI);
    const minRatio = Math.min(ceVolumeOI, peVolumeOI);

    return maxRatio > 0 ? minRatio / maxRatio : 0;
  }

  /**
   * Calculate IV-volume correlation
   * @param {Object} option - Option data
   * @returns {number} IV-volume correlation score (0-1)
   */
  calculateIVVolumeCorrelation(option) {
    // Get historical data from temporal buffer
    const { symbol, strike, type } = option;
    const window = temporalBuffer.getWindow(symbol, strike, type, 300); // 5 minutes

    if (window.length < 3) {
      return 0.5; // Default to middle value if insufficient data
    }

    // Extract IV and volume values
    const ivValues = window.map((data) => data.iv);
    const volumeValues = window.map((data) => data.volume);

    // Calculate correlation coefficient
    const n = window.length;
    const sumIV = ivValues.reduce((sum, val) => sum + val, 0);
    const sumVolume = volumeValues.reduce((sum, val) => sum + val, 0);
    const sumIVVolume = ivValues.reduce(
      (sum, val, i) => sum + val * volumeValues[i],
      0
    );
    const sumIVSq = ivValues.reduce((sum, val) => sum + val * val, 0);
    const sumVolumeSq = volumeValues.reduce((sum, val) => sum + val * val, 0);

    const numerator = n * sumIVVolume - sumIV * sumVolume;
    const denominator = Math.sqrt(
      (n * sumIVSq - sumIV * sumIV) * (n * sumVolumeSq - sumVolume * sumVolume)
    );

    if (denominator === 0) {
      return 0.5; // No correlation
    }

    const correlation = numerator / denominator;

    // Convert to 0-1 scale (absolute value)
    return Math.abs(correlation);
  }

  /**
   * Calculate spread stability
   * @param {Object} option - Option data
   * @returns {number} Spread stability score (0-1)
   */
  calculateSpreadStability(option) {
    // Get historical data from temporal buffer
    const { symbol, strike, type } = option;
    const window = temporalBuffer.getWindow(symbol, strike, type, 300); // 5 minutes

    if (window.length < 3) {
      return 0.5; // Default to middle value if insufficient data
    }

    // Calculate spread for each data point
    const spreads = window.map((data) => {
      // We don't have bid/ask in the buffer, so estimate based on liquidity
      return 1 / (data.liquidity + 1); // Inverse relationship with liquidity
    });

    // Calculate coefficient of variation (lower is more stable)
    const mean = spreads.reduce((sum, val) => sum + val, 0) / spreads.length;
    const variance =
      spreads.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) /
      spreads.length;
    const stdDev = Math.sqrt(variance);

    const coefficientOfVariation = mean > 0 ? stdDev / mean : 1;

    // Convert to stability score (inverse of CV)
    return Math.max(0, 1 - coefficientOfVariation);
  }

  /**
   * Get intent details for explanation
   * @param {Object} snapshot - Market snapshot
   * @param {string} strike - Strike price
   * @param {string} intent - Intent classification
   * @returns {Object} Intent details
   */
  getIntentDetails(snapshot, strike, intent) {
    const { options } = snapshot;

    // Get CE and PE options for the strike
    const ceOption = options.find(
      (opt) => opt.strike === strike && opt.type === "CE"
    );
    const peOption = options.find(
      (opt) => opt.strike === strike && opt.type === "PE"
    );

    if (!ceOption || !peOption) {
      return { reason: "Insufficient data for intent analysis" };
    }

    switch (intent) {
      case "HEDGING":
        return {
          putCallRatio: peOption.volume / ceOption.volume,
          ivSkew: peOption.impliedVol - ceOption.impliedVol,
          reason:
            "High put-call ratio and positive IV skew suggest hedging activity",
        };

      case "UNWINDING":
        return {
          volumeOIRatio: ceOption.volume / ceOption.openInterest,
          spreadWidening: (ceOption.ask - ceOption.bid) / ceOption.bid,
          reason:
            "High volume-to-OI ratio and spread widening suggest position unwinding",
        };

      default:
        return { reason: "Intent details not available" };
    }
  }

  // ... rest of the methods remain the same
  // (checkTemporalPersistence, isValidForRegime, etc.)

  /**
   * Store theory score in database with intent
   * @param {string} symbol - Symbol
   * @param {number} score - Theory score
   * @param {boolean} isValid - Whether the theory is valid
   * @param {Object} explanation - Theory explanation
   * @param {string} snapshotId - Snapshot ID
   * @param {string} intent - Intent classification
   */
  async storeTheoryScore(
    symbol,
    score,
    isValid,
    explanation,
    snapshotId,
    intent
  ) {
    try {
      await prisma.theoryScore.create({
        data: {
          symbol,
          timestamp: new Date(),
          theoryType: this.type,
          score,
          isValid,
          explanation: {
            ...explanation,
            intent,
          },
          snapshotId,
        },
      });
    } catch (error) {
      console.error("Error storing theory score:", error);
    }
  }
}

module.exports = new IVExpansionTheory();
