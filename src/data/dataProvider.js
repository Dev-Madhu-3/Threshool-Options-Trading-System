// src/data/dataProvider.js
const axios = require("axios");
const {
  DHAN_API,
  UNDERLYING_SCRIPTS,
  SEGMENTS,
} = require("../utils/constants");
const { retryWithBackoff } = require("../utils/helpers");
/**
 * Fetch option chain data from external API
 * @param {string} symbol - Symbol to fetch data for
 * @returns {Object} Raw option chain data
 */
async function getOptionChain(symbol) {
  try {
    // This is a mock implementation - replace with actual data provider
    // Examples: TD Ameritrade, Interactive Brokers, Alpha Vantage, etc.

    // For demonstration, we'll return a mock structure
    // In production, this would make an API call to your data provider

    const response = await axios.get(
      `https://api.example.com/options/${symbol}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.DATA_PROVIDER_API_KEY}`,
        },
      }
    );

    return response.data;
  } catch (error) {
    console.error(`Error fetching option chain for ${symbol}:`, error);

    // Return mock data for development
    return generateMockOptionChain(symbol);
  }
}

/**
 * Generate mock option chain data for development
 * @param {string} symbol - Symbol
 * @returns {Object} Mock option chain data
 */
function generateMockOptionChain(symbol) {
  const now = new Date();
  const spotPrice = 400 + Math.random() * 50;
  const expiry = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000); // 14 days from now

  const options = [];
  const strikes = [];

  // Generate strikes around spot price
  for (let i = -10; i <= 10; i++) {
    strikes.push(spotPrice + i * 5);
  }

  // Generate options for each strike
  for (const strike of strikes) {
    // Call option
    options.push({
      strike,
      type: "call",
      bid: Math.max(0.01, spotPrice - strike + Math.random() * 5),
      ask: Math.max(0.02, spotPrice - strike + Math.random() * 5 + 0.01),
      last: Math.max(0.01, spotPrice - strike + Math.random() * 5),
      volume: Math.floor(Math.random() * 1000),
      openInterest: Math.floor(Math.random() * 5000),
      impliedVol: 0.15 + Math.random() * 0.35,
      delta: Math.random(),
      gamma: Math.random() * 0.05,
      theta: -Math.random() * 0.05,
      vega: Math.random() * 0.2,
    });

    // Put option
    options.push({
      strike,
      type: "put",
      bid: Math.max(0.01, strike - spotPrice + Math.random() * 5),
      ask: Math.max(0.02, strike - spotPrice + Math.random() * 5 + 0.01),
      last: Math.max(0.01, strike - spotPrice + Math.random() * 5),
      volume: Math.floor(Math.random() * 1000),
      openInterest: Math.floor(Math.random() * 5000),
      impliedVol: 0.15 + Math.random() * 0.35,
      delta: -Math.random(),
      gamma: Math.random() * 0.05,
      theta: -Math.random() * 0.05,
      vega: Math.random() * 0.2,
    });
  }

  return {
    symbol,
    timestamp: now.toISOString(),
    expiry: expiry.toISOString(),
    spotPrice,
    options,
  };
}

module.exports = {
  getOptionChain,
};
