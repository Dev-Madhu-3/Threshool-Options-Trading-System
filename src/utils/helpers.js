// src/utils/helpers.js
const { OPTION_TYPES } = require("./constants");

/**
 * Format strike price for display
 * @param {string|number} strike - Strike price
 * @returns {string} Formatted strike price
 */
function formatStrike(strike) {
  const strikeNum = parseFloat(strike);
  return strikeNum.toFixed(2);
}

/**
 * Format percentage for display
 * @param {number} value - Value
 * @param {number} decimals - Number of decimals
 * @returns {string} Formatted percentage
 */
function formatPercentage(value, decimals = 2) {
  return `${(value * 100).toFixed(decimals)}%`;
}

/**
 * Format currency for display
 * @param {number} value - Value
 * @param {string} currency - Currency symbol
 * @returns {string} Formatted currency
 */
function formatCurrency(value, currency = "₹") {
  return `${currency}${value.toFixed(2)}`;
}

/**
 * Sleep for a specified number of milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise} Promise that resolves after specified time
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry a function with exponential backoff
 * @param {Function} fn - Function to retry
 * @param {number} maxRetries - Maximum number of retries
 * @param {number} baseDelay - Base delay in milliseconds
 * @returns {Promise} Promise that resolves when function succeeds
 */
async function retryWithBackoff(fn, maxRetries = 3, baseDelay = 1000) {
  let lastError;

  for (let i = 0; i <= maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (i < maxRetries) {
        const delay = baseDelay * Math.pow(2, i);
        console.log(`Retry ${i + 1}/${maxRetries} after ${delay}ms`);
        await sleep(delay);
      }
    }
  }

  throw lastError;
}

/**
 * Check if a market is open
 * @returns {boolean} True if market is open
 */
function isMarketOpen() {
  const now = new Date();
  const day = now.getDay();

  // Check if it's a weekday
  if (day === 0 || day === 6) {
    return false;
  }

  // Check if it's within market hours (9:15 AM to 3:30 PM IST)
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const currentTime = hours * 60 + minutes;
  const marketOpen = 9 * 60 + 15; // 9:15 AM
  const marketClose = 15 * 60 + 30; // 3:30 PM

  return currentTime >= marketOpen && currentTime <= marketClose;
}

/**
 * Get the next expiry date for a symbol
 * @param {Array} expiries - Array of expiry dates
 * @returns {string} Next expiry date
 */
function getNextExpiry(expiries) {
  if (!expiries || expiries.length === 0) {
    return null;
  }

  const now = new Date();
  const futureExpiries = expiries
    .map((expiry) => new Date(expiry))
    .filter((expiry) => expiry > now)
    .sort((a, b) => a - b);

  return futureExpiries.length > 0
    ? futureExpiries[0].toISOString().split("T")[0]
    : null;
}

/**
 * Convert option type from international to Indian convention
 * @param {string} type - Option type ('call' or 'put')
 * @returns {string} Indian option type ('CE' or 'PE')
 */
function toIndianOptionType(type) {
  return type.toLowerCase() === "call" ? OPTION_TYPES.CALL : OPTION_TYPES.PUT;
}

/**
 * Convert option type from Indian to international convention
 * @param {string} type - Option type ('CE' or 'PE')
 * @returns {string} International option type ('call' or 'put')
 */
function fromIndianOptionType(type) {
  return type === OPTION_TYPES.CALL ? "call" : "put";
}

/**
 * Calculate the number of contracts based on position size
 * @param {number} positionSize - Position size as percentage of portfolio
 * @param {number} portfolioValue - Portfolio value
 * @param {number} optionPrice - Option price per contract
 * @returns {number} Number of contracts
 */
function calculateContracts(positionSize, portfolioValue, optionPrice) {
  const maxInvestment = portfolioValue * positionSize;
  const contracts = Math.floor(maxInvestment / (optionPrice * 100)); // 100 shares per contract

  return Math.max(1, contracts); // At least 1 contract
}

module.exports = {
  formatStrike,
  formatPercentage,
  formatCurrency,
  sleep,
  retryWithBackoff,
  isMarketOpen,
  getNextExpiry,
  toIndianOptionType,
  fromIndianOptionType,
  calculateContracts,
};
