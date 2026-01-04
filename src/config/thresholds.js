// src/config/thresholds.js

/**
 * Centralized configuration for all system thresholds
 * Eliminates magic numbers and provides a single source of truth
 */
module.exports = {
  // Trading thresholds
  trading: {
    minConfluenceScore: 60,
    maxDaysToExpiry: 45,
    minDaysToExpiry: 1,
    minLiquidity: 100,
    maxOpenPositions: 5,
    maxPositionSize: 0.02, // 2% of portfolio
    minRiskRewardRatio: 1.0,
  },

  // Theory thresholds
  theories: {
    ivExpansion: {
      minConsecutiveBuckets: 3,
      ivRocThreshold: 0.01,
      volumeConfirmationThreshold: 1.2,
      oiStabilityThreshold: 0.1,
    },
    oiCompression: {
      minConsecutiveBuckets: 3,
      oiRocThreshold: -0.05,
      gammaThreshold: 0.05,
      liquidityThreshold: 50,
    },
    premiumAbsorption: {
      volumeOIRatioThreshold: 0.1,
      spreadCompressionThreshold: 0.05,
      minVolumeThreshold: 100,
    },
    strikeMagnet: {
      maxStrikeDistance: 0.05,
      minLiquidityCluster: 3,
      concentrationThreshold: 0.4,
    },
  },

  // Regime thresholds
  regimes: {
    compression: {
      ivTrendThreshold: -0.02,
      oiTrendThreshold: 0.03,
      minConfidence: 60,
    },
    expansion: {
      ivTrendThreshold: 0.02,
      oiTrendThreshold: -0.03,
      minConfidence: 60,
    },
    highIVTrend: {
      ivPercentileThreshold: 75,
      ivTrendThreshold: 0.01,
      minConfidence: 70,
    },
    ivExhaustion: {
      ivPercentileThreshold: 90,
      ivTrendThreshold: -0.01,
      minConfidence: 70,
    },
    expiryDistortion: {
      daysToExpiryThreshold: 5,
      ivSkewThreshold: 0.1,
      minConfidence: 60,
    },
  },

  // Risk thresholds
  risk: {
    thetaAccelerationFactor: 1.5,
    liquidityDecayFactor: 1.2,
    regimeRiskMultipliers: {
      compression: 0.8,
      expansion: 1.2,
      highIVTrend: 1.1,
      ivExhaustion: 1.5,
      expiryDistortion: 1.3,
    },
    maxDailyLoss: 1000,
    maxConsecutiveLosses: 3,
  },

  // Exit thresholds
  exit: {
    profitTarget: 0.5,
    stopLoss: 0.8,
    timeExit: 3,
    exitScoreThreshold: 0.7,
    ivStallThreshold: 0.05,
    liquidityFadeThreshold: 0.3,
    timePressureThreshold: 0.5,
    oiUnwindThreshold: 0.2,
    edgeHalfLife: 3, // days
  },

  // Market time thresholds
  marketTime: {
    // Indian market hours
    marketOpen: "09:15",
    marketClose: "15:30",
    lunchStart: "12:30",
    lunchEnd: "13:30",

    // Risk multipliers by time
    timeRiskMultipliers: {
      OPENING: 1.3, // 9:15-9:30
      MORNING: 1.0, // 9:30-12:30
      LUNCH: 0.8, // 12:30-13:30
      AFTERNOON: 1.1, // 13:30-15:00
      CLOSING: 1.4, // 15:00-15:30
    },
  },

  // System thresholds
  system: {
    dataFetchInterval: 3000, // 3 seconds (Dhan API limit)
    processingInterval: 3000,
    monitoringInterval: 300000, // 5 minutes
    maxRetries: 3,
    retryDelay: 1000,
    connectionTimeout: 5000,
  },
};
