// src/core/intentClassifier.js

/**
 * Intent Classifier
 * Classifies market behavior as POSITIONING, HEDGING, UNWINDING, or NOISE
 */
class IntentClassifier {
  constructor() {
    this.intentThresholds = {
      positioning: {
        volumeOIConsistency: 0.7,
        ivVolumeCorrelation: 0.5,
        spreadStability: 0.6,
        directionalBias: 0.6,
      },
      hedging: {
        putCallRatio: 1.3,
        ivSkewDirection: "positive",
        spreadStability: 0.5,
      },
      unwinding: {
        volumeOIRatio: 1.5,
        spreadWidening: 0.2,
        oiChangeDirection: "negative",
      },
    };
  }

  /**
   * Classify intent for a specific strike
   * @param {Object} snapshot - Market snapshot
   * @param {string} strike - Strike price
   * @returns {Object} Intent classification with confidence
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
      return {
        intent: "UNKNOWN",
        confidence: 0,
        reason: "Insufficient data for intent analysis",
      };
    }

    // Calculate intent metrics
    const metrics = this.calculateIntentMetrics(ceOption, peOption, snapshot);

    // Classify intent
    const positioningScore = this.calculatePositioningScore(metrics);
    const hedgingScore = this.calculateHedgingScore(metrics);
    const unwindingScore = this.calculateUnwindingScore(metrics);

    // Determine intent with highest score
    const scores = [
      { intent: "POSITIONING", score: positioningScore },
      { intent: "HEDGING", score: hedgingScore },
      { intent: "UNWINDING", score: unwindingScore },
    ];

    scores.sort((a, b) => b.score - a.score);

    const topIntent = scores[0];

    // Calculate confidence
    const totalScore = positioningScore + hedgingScore + unwindingScore;
    const confidence = totalScore > 0 ? topIntent.score / totalScore : 0;

    // Default to NOISE if confidence is too low
    if (confidence < 0.4) {
      return {
        intent: "NOISE",
        confidence,
        reason: "Low confidence in intent classification",
        metrics,
      };
    }

    return {
      intent: topIntent.intent,
      confidence,
      reason: this.getIntentReason(topIntent.intent, metrics),
      metrics,
      scores,
    };
  }

  /**
   * Calculate intent metrics
   * @param {Object} ceOption - CE option
   * @param {Object} peOption - PE option
   * @param {Object} snapshot - Market snapshot
   * @returns {Object} Intent metrics
   */
  calculateIntentMetrics(ceOption, peOption, snapshot) {
    // Volume-OI consistency
    const ceVolumeOI =
      ceOption.openInterest > 0 ? ceOption.volume / ceOption.openInterest : 0;
    const peVolumeOI =
      peOption.openInterest > 0 ? peOption.volume / peOption.openInterest : 0;
    const volumeOIConsistency =
      Math.max(ceVolumeOI, peVolumeOI) > 0
        ? Math.min(ceVolumeOI, peVolumeOI) / Math.max(ceVolumeOI, peVolumeOI)
        : 0;

    // Put-call ratio
    const putCallRatio =
      ceOption.volume > 0 ? peOption.volume / ceOption.volume : 0;

    // IV skew
    const ivSkew = peOption.impliedVol - ceOption.impliedVol;
    const ivSkewDirection = ivSkew > 0 ? "positive" : "negative";

    // Spread stability
    const ceSpread = ceOption.ask - ceOption.bid;
    const peSpread = peOption.ask - peOption.bid;
    const ceMidPrice = (ceOption.bid + ceOption.ask) / 2;
    const peMidPrice = (peOption.bid + peOption.ask) / 2;
    const ceSpreadPercent = ceMidPrice > 0 ? ceSpread / ceMidPrice : 1;
    const peSpreadPercent = peMidPrice > 0 ? peSpread / peMidPrice : 1;
    const spreadStability = 1 / ((ceSpreadPercent + peSpreadPercent) / 2);

    // Volume-OI ratio
    const volumeOIRatio =
      (ceOption.volume + peOption.volume) /
      (ceOption.openInterest + peOption.openInterest);

    // OI change direction
    const oiChange = ceOption.oiChange + peOption.oiChange;
    const oiChangeDirection = oiChange > 0 ? "positive" : "negative";

    // Directional bias
    const totalVolume = ceOption.volume + peOption.volume;
    const callVolumeRatio =
      totalVolume > 0 ? ceOption.volume / totalVolume : 0.5;
    const directionalBias = Math.abs(callVolumeRatio - 0.5) * 2; // 0-1 scale

    return {
      volumeOIConsistency,
      putCallRatio,
      ivSkew,
      ivSkewDirection,
      spreadStability,
      volumeOIRatio,
      oiChangeDirection,
      directionalBias,
    };
  }

  /**
   * Calculate positioning score
   * @param {Object} metrics - Intent metrics
   * @returns {number} Positioning score
   */
  calculatePositioningScore(metrics) {
    const thresholds = this.intentThresholds.positioning;
    let score = 0;

    // Volume-OI consistency
    if (metrics.volumeOIConsistency >= thresholds.volumeOIConsistency) {
      score += 0.25;
    }

    // Spread stability
    if (metrics.spreadStability >= thresholds.spreadStability) {
      score += 0.25;
    }

    // Directional bias
    if (metrics.directionalBias >= thresholds.directionalBias) {
      score += 0.25;
    }

    // Balanced put-call ratio (not extreme)
    if (metrics.putCallRatio >= 0.7 && metrics.putCallRatio <= 1.3) {
      score += 0.25;
    }

    return score;
  }

  /**
   * Calculate hedging score
   * @param {Object} metrics - Intent metrics
   * @returns {number} Hedging score
   */
  calculateHedgingScore(metrics) {
    const thresholds = this.intentThresholds.hedging;
    let score = 0;

    // Put-call ratio
    if (metrics.putCallRatio >= thresholds.putCallRatio) {
      score += 0.4;
    }

    // IV skew direction
    if (metrics.ivSkewDirection === thresholds.ivSkewDirection) {
      score += 0.3;
    }

    // Spread stability
    if (metrics.spreadStability >= thresholds.spreadStability) {
      score += 0.3;
    }

    return score;
  }

  /**
   * Calculate unwinding score
   * @param {Object} metrics - Intent metrics
   * @returns {number} Unwinding score
   */
  calculateUnwindingScore(metrics) {
    const thresholds = this.intentThresholds.unwinding;
    let score = 0;

    // Volume-OI ratio
    if (metrics.volumeOIRatio >= thresholds.volumeOIRatio) {
      score += 0.4;
    }

    // OI change direction
    if (metrics.oiChangeDirection === thresholds.oiChangeDirection) {
      score += 0.3;
    }

    // Spread widening
    if (metrics.spreadStability < 1 - thresholds.spreadWidening) {
      score += 0.3;
    }

    return score;
  }

  /**
   * Get intent reason
   * @param {string} intent - Intent classification
   * @param {Object} metrics - Intent metrics
   * @returns {string} Intent reason
   */
  getIntentReason(intent, metrics) {
    switch (intent) {
      case "POSITIONING":
        return `Positioning intent detected: Volume-OI consistency (${metrics.volumeOIConsistency.toFixed(
          2
        )}), directional bias (${metrics.directionalBias.toFixed(2)})`;

      case "HEDGING":
        return `Hedging intent detected: Put-call ratio (${metrics.putCallRatio.toFixed(
          2
        )}), IV skew direction (${metrics.ivSkewDirection})`;

      case "UNWINDING":
        return `Unwinding intent detected: Volume-OI ratio (${metrics.volumeOIRatio.toFixed(
          2
        )}), OI change direction (${metrics.oiChangeDirection})`;

      default:
        return "Intent reason not available";
    }
  }
}

// Singleton instance
const intentClassifier = new IntentClassifier();

module.exports = intentClassifier;
