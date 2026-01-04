// src/utils/constants.js

// Dhan API configuration
const DHAN_API = {
  BASE_URL: "https://api.dhan.co",
  TIMEOUT: 5000,
  RATE_LIMIT: 3000, // 3 seconds
};

// Underlying script codes for Dhan
const UNDERLYING_SCRIPTS = {
  NIFTY: 13,
  BANKNIFTY: 23,
  FINNIFTY: 27,
};

// Option types
const OPTION_TYPES = {
  CALL: "CE",
  PUT: "PE",
};

// Market segments
const SEGMENTS = {
  INDEX_OPTIONS: "IDX_I",
};

// Regime types
const REGIME_TYPES = {
  COMPRESSION: "compression",
  EXPANSION: "expansion",
  HIGH_IV_TREND: "highIVTrend",
  IV_EXHAUSTION: "ivExhaustion",
  EXPIRY_DISTORTION: "expiryDistortion",
};

// Theory types
const THEORY_TYPES = {
  IV_EXPANSION: "ivExpansion",
  OI_COMPRESSION: "oiCompression",
  PREMIUM_ABSORPTION: "premiumAbsorption",
  STRIKE_MAGNET: "strikeMagnet",
};

// Trade statuses
const TRADE_STATUSES = {
  PENDING: "pending",
  OPEN: "open",
  CLOSED: "closed",
  CANCELLED: "cancelled",
  FAILED: "failed",
};

// Execution modes
const EXECUTION_MODES = {
  SIMULATE: "SIMULATE",
  LIVE: "LIVE",
};

// Spread types
const SPREAD_TYPES = {
  CREDIT_CALL: "creditCall",
  CREDIT_PUT: "creditPut",
  DEBIT_CALL: "debitCall",
  DEBIT_PUT: "debitPut",
  IRON_CONDOR: "ironCondor",
};

module.exports = {
  DHAN_API,
  UNDERLYING_SCRIPTS,
  OPTION_TYPES,
  SEGMENTS,
  REGIME_TYPES,
  THEORY_TYPES,
  TRADE_STATUSES,
  EXECUTION_MODES,
  SPREAD_TYPES,
};
