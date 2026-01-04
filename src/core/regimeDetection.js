// src/core/regimeDetection.js
const { PrismaClient } = require("@prisma/client");
const { getHistoricalData } = require("../data/dataProvider");
const { zScoreNormalize } = require("./normalization");
const { publishToRedis } = require("../config/redis");

const prisma = new PrismaClient();

async function detectRegime(symbol, currentData) {
  try {
    // Get historical data for comparison
    const historicalData = await getHistoricalData(symbol, 30); // Last 30 days

    // Extract IV and OI data
    const ivData = extractIVData(currentData, historicalData);
    const oiData = extractOIData(currentData, historicalData);

    // Detect different regime types
    const compressionScore = detectCompression(ivData, oiData);
    const expansionScore = detectExpansion(ivData, oiData);
    const highIVTrendScore = detectHighIVTrend(ivData);
    const ivExhaustionScore = detectIVExhaustion(ivData);
    const expiryDistortionScore = detectExpiryDistortion(currentData);

    // Determine the most likely regime
    const regimes = [
      { type: "compression", score: compressionScore },
      { type: "expansion", score: expansionScore },
      { type: "highIVTrend", score: highIVTrendScore },
      { type: "ivExhaustion", score: ivExhaustionScore },
      { type: "expiryDistortion", score: expiryDistortionScore },
    ];

    // Sort by score (descending)
    regimes.sort((a, b) => b.score - a.score);

    // Get the top regime
    const topRegime = regimes[0];

    // Determine allowed and blocked theories for this regime
    const { allowedTheories, blockedTheories } = getTheoryPermissions(
      topRegime.type
    );

    // Create regime object with theory permissions
    const regime = {
      type: topRegime.type,
      confidence: topRegime.score,
      allowedTheories,
      blockedTheories,
      allScores: regimes,
    };

    // Store regime in database
    const regimeRecord = await prisma.regime.create({
      data: {
        symbol,
        timestamp: new Date(),
        type: topRegime.type,
        confidence: topRegime.score,
      },
    });

    // Publish to Redis
    await publishToRedis(`regime:${symbol}`, {
      ...regime,
      timestamp: regimeRecord.timestamp,
      id: regimeRecord.id,
    });

    return regime;
  } catch (error) {
    console.error("Error detecting regime:", error);
    return {
      type: "unknown",
      confidence: 0,
      allowedTheories: [],
      blockedTheories: [],
      id: null,
      error: error.message,
    };
  }
}

/**
 * Get theory permissions for a regime
 * @param {string} regimeType - Regime type
 * @returns {Object} Theory permissions
 */
function getTheoryPermissions(regimeType) {
  const permissions = {
    compression: {
      allowedTheories: [
        "ivExpansion",
        "oiCompression",
        "premiumAbsorption",
        "strikeMagnet",
      ],
      blockedTheories: [],
    },
    expansion: {
      allowedTheories: ["premiumAbsorption", "strikeMagnet"],
      blockedTheories: ["ivExpansion", "oiCompression"],
    },
    highIVTrend: {
      allowedTheories: ["ivExpansion", "strikeMagnet"],
      blockedTheories: ["oiCompression"],
    },
    ivExhaustion: {
      allowedTheories: ["premiumAbsorption", "strikeMagnet"],
      blockedTheories: ["ivExpansion"],
    },
    expiryDistortion: {
      allowedTheories: ["strikeMagnet"],
      blockedTheories: ["ivExpansion", "oiCompression", "premiumAbsorption"],
    },
    unknown: {
      allowedTheories: [],
      blockedTheories: [
        "ivExpansion",
        "oiCompression",
        "premiumAbsorption",
        "strikeMagnet",
      ],
    },
  };

  return permissions[regimeType] || permissions.unknown;
}


/**
 * Detect compression regime
 * @param {Array} ivData - IV time series data
 * @param {Array} oiData - OI time series data
 * @returns {number} Confidence score (0-100)
 */
function detectCompression(ivData, oiData) {
  if (!ivData || ivData.length < 5 || !oiData || oiData.length < 5) {
    return 0;
  }

  // Normalize IV and OI data
  const normalizedIV = zScoreNormalize(ivData.map((d) => d.value));
  const normalizedOI = zScoreNormalize(oiData.map((d) => d.value));

  // Calculate recent trend (last 5 data points)
  const recentIV = normalizedIV.slice(-5);
  const recentOI = normalizedOI.slice(-5);

  // Check if IV is decreasing (compressing)
  const ivTrend = calculateTrend(recentIV);

  // Check if OI is increasing (building up)
  const oiTrend = calculateTrend(recentOI);

  // Compression is characterized by decreasing IV and increasing OI
  let compressionScore = 0;

  if (ivTrend < -0.1) {
    // IV decreasing
    compressionScore += Math.abs(ivTrend) * 50;
  }

  if (oiTrend > 0.1) {
    // OI increasing
    compressionScore += oiTrend * 50;
  }

  // Cap at 100
  return Math.min(100, Math.max(0, compressionScore));
}

/**
 * Detect expansion regime
 * @param {Array} ivData - IV time series data
 * @param {Array} oiData - OI time series data
 * @returns {number} Confidence score (0-100)
 */
function detectExpansion(ivData, oiData) {
  if (!ivData || ivData.length < 5 || !oiData || oiData.length < 5) {
    return 0;
  }

  // Normalize IV and OI data
  const normalizedIV = zScoreNormalize(ivData.map((d) => d.value));
  const normalizedOI = zScoreNormalize(oiData.map((d) => d.value));

  // Calculate recent trend (last 5 data points)
  const recentIV = normalizedIV.slice(-5);
  const recentOI = normalizedOI.slice(-5);

  // Check if IV is increasing (expanding)
  const ivTrend = calculateTrend(recentIV);

  // Check if OI is decreasing (unwinding)
  const oiTrend = calculateTrend(recentOI);

  // Expansion is characterized by increasing IV and decreasing OI
  let expansionScore = 0;

  if (ivTrend > 0.1) {
    // IV increasing
    expansionScore += ivTrend * 50;
  }

  if (oiTrend < -0.1) {
    // OI decreasing
    expansionScore += Math.abs(oiTrend) * 50;
  }

  // Cap at 100
  return Math.min(100, Math.max(0, expansionScore));
}

/**
 * Detect high IV trend regime
 * @param {Array} ivData - IV time series data
 * @returns {number} Confidence score (0-100)
 */
function detectHighIVTrend(ivData) {
  if (!ivData || ivData.length < 10) {
    return 0;
  }

  // Get current IV level
  const currentIV = ivData[ivData.length - 1].value;

  // Get historical IV percentiles
  const ivValues = ivData.map((d) => d.value);
  ivValues.sort((a, b) => a - b);

  const p75 = ivValues[Math.floor(ivValues.length * 0.75)];
  const p90 = ivValues[Math.floor(ivValues.length * 0.9)];

  // Check if current IV is in high percentile
  let highIVScore = 0;

  if (currentIV > p75) {
    highIVScore = 50;
  }

  if (currentIV > p90) {
    highIVScore = 75;
  }

  // Check if IV is in an uptrend
  const normalizedIV = zScoreNormalize(ivValues);
  const recentIV = normalizedIV.slice(-10);
  const ivTrend = calculateTrend(recentIV);

  if (ivTrend > 0.1) {
    highIVScore += ivTrend * 25;
  }

  // Cap at 100
  return Math.min(100, Math.max(0, highIVScore));
}

/**
 * Detect IV exhaustion regime
 * @param {Array} ivData - IV time series data
 * @returns {number} Confidence score (0-100)
 */
function detectIVExhaustion(ivData) {
  if (!ivData || ivData.length < 10) {
    return 0;
  }

  // Get current IV level
  const currentIV = ivData[ivData.length - 1].value;

  // Get historical IV percentiles
  const ivValues = ivData.map((d) => d.value);
  ivValues.sort((a, b) => a - b);

  const p90 = ivValues[Math.floor(ivValues.length * 0.9)];
  const p95 = ivValues[Math.floor(ivValues.length * 0.95)];

  // Check if current IV is at extreme high levels
  let exhaustionScore = 0;

  if (currentIV > p90) {
    exhaustionScore = 50;
  }

  if (currentIV > p95) {
    exhaustionScore = 75;
  }

  // Check if IV has peaked and is starting to decline
  const normalizedIV = zScoreNormalize(ivValues);
  const recentIV = normalizedIV.slice(-10);
  const ivTrend = calculateTrend(recentIV);

  if (ivTrend < -0.1) {
    exhaustionScore += Math.abs(ivTrend) * 25;
  }

  // Cap at 100
  return Math.min(100, Math.max(0, exhaustionScore));
}

/**
 * Detect expiry distortion regime
 * @param {Object} currentData - Current option chain data
 * @returns {number} Confidence score (0-100)
 */
function detectExpiryDistortion(currentData) {
  if (!currentData || !currentData.options || !currentData.expiry) {
    return 0;
  }

  // Calculate days to expiry
  const now = new Date();
  const expiryDate = new Date(currentData.expiry);
  const daysToExpiry = Math.ceil((expiryDate - now) / (1000 * 60 * 60 * 24));

  // Check if we're close to expiry (less than 5 days)
  if (daysToExpiry > 5) {
    return 0;
  }

  // Calculate IV skew across strikes
  const callOptions = currentData.options.filter((opt) => opt.type === "call");
  const putOptions = currentData.options.filter((opt) => opt.type === "put");

  // Calculate average IV for calls and puts
  const avgCallIV =
    callOptions.reduce((sum, opt) => sum + opt.impliedVol, 0) /
    callOptions.length;
  const avgPutIV =
    putOptions.reduce((sum, opt) => sum + opt.impliedVol, 0) /
    putOptions.length;

  // Calculate IV skew
  const ivSkew = Math.abs(avgCallIV - avgPutIV);

  // Higher skew indicates more distortion
  let distortionScore = 0;

  if (ivSkew > 0.05) {
    distortionScore = 50;
  }

  if (ivSkew > 0.1) {
    distortionScore = 75;
  }

  // Add proximity to expiry factor
  const proximityFactor = Math.max(0, (5 - daysToExpiry) / 5) * 25;
  distortionScore += proximityFactor;

  // Cap at 100
  return Math.min(100, Math.max(0, distortionScore));
}

/**
 * Extract IV time series data
 * @param {Object} currentData - Current option chain data
 * @param {Array} historicalData - Historical option chain data
 * @returns {Array} IV time series data
 */
function extractIVData(currentData, historicalData) {
  const ivData = [];

  // Add historical data
  if (historicalData && historicalData.length > 0) {
    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        // Calculate average IV across all options
        const avgIV =
          data.options.reduce((sum, opt) => sum + opt.impliedVol, 0) /
          data.options.length;
        ivData.push({
          timestamp: data.timestamp,
          value: avgIV,
        });
      }
    }
  }

  // Add current data
  if (currentData && currentData.options && currentData.options.length > 0) {
    const avgIV =
      currentData.options.reduce((sum, opt) => sum + opt.impliedVol, 0) /
      currentData.options.length;
    ivData.push({
      timestamp: currentData.timestamp,
      value: avgIV,
    });
  }

  // Sort by timestamp
  ivData.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  return ivData;
}

/**
 * Extract OI time series data
 * @param {Object} currentData - Current option chain data
 * @param {Array} historicalData - Historical option chain data
 * @returns {Array} OI time series data
 */
function extractOIData(currentData, historicalData) {
  const oiData = [];

  // Add historical data
  if (historicalData && historicalData.length > 0) {
    for (const data of historicalData) {
      if (data.options && data.options.length > 0) {
        // Calculate total OI across all options
        const totalOI = data.options.reduce(
          (sum, opt) => sum + opt.openInterest,
          0
        );
        oiData.push({
          timestamp: data.timestamp,
          value: totalOI,
        });
      }
    }
  }

  // Add current data
  if (currentData && currentData.options && currentData.options.length > 0) {
    const totalOI = currentData.options.reduce(
      (sum, opt) => sum + opt.openInterest,
      0
    );
    oiData.push({
      timestamp: currentData.timestamp,
      value: totalOI,
    });
  }

  // Sort by timestamp
  oiData.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  return oiData;
}

/**
 * Calculate trend of a time series
 * @param {Array} values - Array of values
 * @returns {number} Trend value (-1 to 1)
 */
function calculateTrend(values) {
  if (!values || values.length < 2) {
    return 0;
  }

  // Simple linear regression
  const n = values.length;
  const x = Array.from({ length: n }, (_, i) => i);
  const y = values;

  const sumX = x.reduce((sum, val) => sum + val, 0);
  const sumY = y.reduce((sum, val) => sum + val, 0);
  const sumXY = x.reduce((sum, val, i) => sum + val * y[i], 0);
  const sumXX = x.reduce((sum, val) => sum + val * val, 0);

  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);

  // Normalize to [-1, 1]
  return Math.max(-1, Math.min(1, slope));
}

module.exports = {
  detectRegime,
  getTheoryPermissions
};
