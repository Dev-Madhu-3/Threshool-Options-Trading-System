// src/core/normalization.js
const {
  calculateLiquidityScore,
  calculateMidPrice,
  calculateDaysToExpiry,
} = require("../utils/calculations");

/**
 * Normalize raw option chain data from Dhan API
 * @param {Object} rawData - Raw option chain data from Dhan
 * @param {string} symbol - Symbol
 * @param {string} expiry - Expiry date
 * @returns {Object} Normalized option chain data
 */
function normalizeOptionChain(rawData, symbol, expiry) {
  if (!rawData || !rawData.strikes || !rawData.underlyingPrice) {
    return {};
  }

  const { strikes, underlyingPrice } = rawData;

  // Normalize each option
  const normalizedOptions = [];

  // Find ATM strike
  const atmStrike = findATMStrike(strikes, underlyingPrice);

  for (const strikeData of strikes) {
    // Process CE option
    if (strikeData.CE) {
      const ceOption = normalizeSingleOption(
        strikeData.strike,
        "CE",
        strikeData.CE,
        underlyingPrice,
        atmStrike
      );
      normalizedOptions.push(ceOption);
    }

    // Process PE option
    if (strikeData.PE) {
      const peOption = normalizeSingleOption(
        strikeData.strike,
        "PE",
        strikeData.PE,
        underlyingPrice,
        atmStrike
      );
      normalizedOptions.push(peOption);
    }
  }

  return {
    symbol,
    expiry,
    underlyingPrice,
    options: normalizedOptions,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Normalize a single option
 * @param {string} strike - Strike price (as string from Dhan)
 * @param {string} type - Option type ("CE" or "PE")
 * @param {Object} optionData - Option data from Dhan
 * @param {number} underlyingPrice - Underlying price
 * @param {string} atmStrike - ATM strike
 * @returns {Object} Normalized option data
 */
function normalizeSingleOption(
  strike,
  type,
  optionData,
  underlyingPrice,
  atmStrike
) {
  // Calculate spread
  const spread = optionData.ask - optionData.bid;

  // Calculate liquidity score (NSE-style)
  const liquidityScore = calculateLiquidityScore(
    optionData.bid,
    optionData.ask,
    optionData.volume,
    optionData.oi
  );

  // Check if this is ATM
  const isATM = strike === atmStrike;

  // Calculate distance from ATM
  const distanceFromATM =
    Math.abs(parseFloat(strike) - parseFloat(atmStrike)) / underlyingPrice;

  return {
    strike, // Keep as string for Dhan compatibility
    type, // "CE" or "PE" (Indian market convention)
    ltp: optionData.ltp,
    bid: optionData.bid,
    ask: optionData.ask,
    spread,
    volume: optionData.volume,
    volumeChange: optionData.volumeChange || 0,
    openInterest: optionData.oi,
    oiChange: optionData.oiChange || 0,
    impliedVol: optionData.iv,
    delta: optionData.delta,
    gamma: optionData.gamma,
    theta: optionData.theta,
    vega: optionData.vega,
    liquidityScore,
    isATM,
    distanceFromATM,
  };
}

/**
 * Find ATM strike from strikes data
 * @param {Array} strikes - Array of strikes from Dhan
 * @param {number} underlyingPrice - Underlying price
 * @returns {string} ATM strike
 */
function findATMStrike(strikes, underlyingPrice) {
  let atmStrike = null;
  let minDistance = Infinity;

  for (const strikeData of strikes) {
    const distance = Math.abs(parseFloat(strikeData.strike) - underlyingPrice);

    if (distance < minDistance) {
      minDistance = distance;
      atmStrike = strikeData.strike;
    }
  }

  return atmStrike;
}

/**
 * Normalize time series data for analysis
 * @param {Array} timeSeries - Array of time series data points
 * @returns {Array} Normalized time series
 */
function normalizeTimeSeries(timeSeries) {
  if (!timeSeries || timeSeries.length === 0) {
    return [];
  }

  // Find min and max values
  const values = timeSeries.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;

  // Avoid division by zero
  if (range === 0) {
    return timeSeries.map((point) => ({
      ...point,
      normalizedValue: 0.5,
    }));
  }

  // Normalize each point to [0, 1]
  return timeSeries.map((point) => ({
    ...point,
    normalizedValue: (point.value - min) / range,
  }));
}

/**
 * Z-score normalization
 * @param {Array} values - Array of values
 * @returns {Array} Z-score normalized values
 */
function zScoreNormalize(values) {
  if (!values || values.length === 0) {
    return [];
  }

  // Calculate mean and standard deviation
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) /
    values.length;
  const stdDev = Math.sqrt(variance);

  // Avoid division by zero
  if (stdDev === 0) {
    return values.map(() => 0);
  }

  // Calculate Z-scores
  return values.map((value) => (value - mean) / stdDev);
}

module.exports = {
  normalizeOptionChain,
  normalizeTimeSeries,
  zScoreNormalize,
};
