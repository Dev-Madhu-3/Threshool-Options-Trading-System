// src/utils/calculations.js

/**
 * Calculate days to expiry
 * @param {Date|string} expiry - Expiry date
 * @returns {number} Days to expiry
 */
function calculateDaysToExpiry(expiry) {
  const expiryDate = new Date(expiry);
  const now = new Date();
  const diffTime = expiryDate - now;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Calculate probability from delta
 * @param {number} delta - Option delta
 * @param {string} type - Option type ('CE' or 'PE')
 * @returns {number} Probability (0-1)
 */
function calculateProbability(delta, type) {
  if (type === "CE") {
    return Math.max(0, Math.min(1, delta));
  } else {
    return Math.max(0, Math.min(1, -delta));
  }
}

/**
 * Calculate liquidity score (NSE-style)
 * @param {number} bid - Bid price
 * @param {number} ask - Ask price
 * @param {number} volume - Volume
 * @param {number} openInterest - Open interest
 * @returns {number} Liquidity score (0-100)
 */
function calculateLiquidityScore(bid, ask, volume, openInterest) {
  // Calculate bid-ask spread
  const spread = ask - bid;
  const midPrice = (bid + ask) / 2;
  const spreadPercentage = midPrice > 0 ? spread / midPrice : 1;

  // NSE-style liquidity calculation
  // Higher volume and OI increase liquidity
  // Lower spread increases liquidity
  const volumeScore = Math.min(100, volume / 10);
  const oiScore = Math.min(100, openInterest / 100);
  const spreadScore = Math.max(0, 100 - spreadPercentage * 1000);

  // Calculate weighted average
  return spreadScore * 0.5 + volumeScore * 0.25 + oiScore * 0.25;
}

/**
 * Calculate mid price
 * @param {number} bid - Bid price
 * @param {number} ask - Ask price
 * @returns {number} Mid price
 */
function calculateMidPrice(bid, ask) {
  return (bid + ask) / 2;
}

/**
 * Calculate theoretical option price using Black-Scholes
 * @param {Object} params - Option parameters
 * @returns {number} Option price
 */
function calculateBlackScholes(params) {
  const { spotPrice, strike, riskFreeRate, volatility, timeToExpiry, type } =
    params;

  // Calculate d1 and d2
  const d1 =
    (Math.log(spotPrice / strike) +
      (riskFreeRate + 0.5 * volatility * volatility) * timeToExpiry) /
    (volatility * Math.sqrt(timeToExpiry));

  const d2 = d1 - volatility * Math.sqrt(timeToExpiry);

  // Calculate option price based on type
  if (type === "CE") {
    return (
      spotPrice * normalCDF(d1) -
      strike * Math.exp(-riskFreeRate * timeToExpiry) * normalCDF(d2)
    );
  } else {
    return (
      strike * Math.exp(-riskFreeRate * timeToExpiry) * normalCDF(-d2) -
      spotPrice * normalCDF(-d1)
    );
  }
}

/**
 * Normal cumulative distribution function
 * @param {number} x - Value
 * @returns {number} CDF value
 */
function normalCDF(x) {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;

  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x) / Math.sqrt(2.0);

  const t = 1.0 / (1.0 + p * x);
  const y =
    1.0 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);

  return 0.5 * (1.0 + sign * y);
}

/**
 * Calculate implied volatility from option price
 * @param {Object} params - Option parameters
 * @param {number} marketPrice - Market price of the option
 * @returns {number} Implied volatility
 */
function calculateImpliedVolatility(params, marketPrice) {
  // Newton-Raphson method to find implied volatility
  let volatility = 0.5; // Initial guess
  const epsilon = 0.00001;
  const maxIterations = 100;

  for (let i = 0; i < maxIterations; i++) {
    const price = calculateBlackScholes({ ...params, volatility });
    const vega = calculateVega(params, volatility);

    if (Math.abs(price - marketPrice) < epsilon) {
      return volatility;
    }

    volatility = volatility - (price - marketPrice) / vega;

    if (volatility <= 0) {
      volatility = 0.001; // Reset if negative
    }
  }

  return volatility;
}

/**
 * Calculate option vega
 * @param {Object} params - Option parameters
 * @param {number} volatility - Volatility
 * @returns {number} Vega
 */
function calculateVega(params, volatility) {
  const { spotPrice, strike, riskFreeRate, timeToExpiry } = params;

  const d1 =
    (Math.log(spotPrice / strike) +
      (riskFreeRate + 0.5 * volatility * volatility) * timeToExpiry) /
    (volatility * Math.sqrt(timeToExpiry));

  return (spotPrice * Math.sqrt(timeToExpiry) * normalPDF(d1)) / 100;
}

/**
 * Normal probability density function
 * @param {number} x - Value
 * @returns {number} PDF value
 */
function normalPDF(x) {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

module.exports = {
  calculateDaysToExpiry,
  calculateProbability,
  calculateLiquidityScore,
  calculateMidPrice,
  calculateBlackScholes,
  calculateImpliedVolatility,
  normalCDF,
  normalPDF,
};
