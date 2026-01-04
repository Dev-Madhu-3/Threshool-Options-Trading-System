// src/config/trading.js
module.exports = {
  // Trading parameters
  MAX_POSITIONS: 5,
  MAX_POSITION_SIZE: 0.02, // 2% of portfolio
  MIN_RISK_REWARD_RATIO: 1.0,

  // Exit parameters
  PROFIT_TARGET: 0.5, // 50% of entry price
  STOP_LOSS: 0.8, // 80% of entry price
  TIME_EXIT: 3, // 3 days before expiry
  IV_TARGET: 0.3, // 30% IV change
  OI_UNWIND_THRESHOLD: 0.4, // 40% OI change
  LIQUIDITY_WITHDRAWAL_THRESHOLD: 0.5, // 50% liquidity change

  // Data parameters
  DATA_FETCH_INTERVAL: 60000, // 1 minute
  PROCESSING_INTERVAL: 60000, // 1 minute

  // Theory parameters
  MIN_CONFLUENCE_SCORE: 60,
  MAX_DAYS_TO_EXPIRY: 45,
  MIN_DAYS_TO_EXPIRY: 1,
  MIN_LIQUIDITY: 100,

  // Strike selection parameters
  DELTA_TARGET: 0.3,
  MAX_STRIKE_DISTANCE: 0.1, // 10% of spot price
};
