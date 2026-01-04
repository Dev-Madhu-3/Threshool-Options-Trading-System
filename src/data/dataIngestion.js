// src/data/dataIngestion.js
const { PrismaClient } = require('@prisma/client');
const { getOptionChain, getCachedExpiries } = require('./dataProvider');
const snapshotManager = require('./snapshotManager');
const normalization = require('../core/normalization');
const { publishToRedis } = require('../config/redis');
const { isMarketOpen } = require('../utils/helpers');

const prisma = new PrismaClient();

let ioInstance;
let ingestionIntervals = {}; // Separate intervals for each symbol/expiry combination

/**
 * Start the data ingestion process
 * @param {Object} io - Socket.io instance
 */
function start(io) {
  ioInstance = io;

  // Get symbols to trade
  const symbols = process.env.TRADING_SYMBOLS
    ? process.env.TRADING_SYMBOLS.split(",")
    : ["NIFTY", "BANKNIFTY"];

  // Start ingestion for each symbol
  for (const symbol of symbols) {
    startSymbolIngestion(symbol);
  }

  console.log("Data ingestion started");
}

/**
 * Start ingestion for a specific symbol
 * @param {string} symbol - Symbol to ingest
 */
async function startSymbolIngestion(symbol) {
  try {
    // Get cached expiries for the symbol
    const expiries = await getCachedExpiries(symbol);

    if (expiries.length === 0) {
      console.error(`No expiries found for ${symbol}`);
      return;
    }

    // For each expiry, start an ingestion interval
    for (const expiry of expiries) {
      const key = `${symbol}_${expiry}`;

      // Clear any existing interval for this symbol/expiry
      if (ingestionIntervals[key]) {
        clearInterval(ingestionIntervals[key]);
      }

      // Initial data fetch
      await fetchAndProcessOptionChain(symbol, expiry);

      // Set up recurring data fetch (every 3 seconds as per Dhan API rate limit)
      ingestionIntervals[key] = setInterval(async () => {
        await fetchAndProcessOptionChain(symbol, expiry);
      }, 3000);
    }
  } catch (error) {
    console.error(`Error starting ingestion for ${symbol}:`, error);
  }
}

/**
 * Fetch and process option chain data for a specific symbol and expiry
 * @param {string} symbol - Symbol
 * @param {string} expiry - Expiry date
 */
async function fetchAndProcessOptionChain(symbol, expiry) {
  try {
    // Fetch raw option chain data
    const rawData = await getOptionChain(symbol, "IDX_I", expiry);

    if (!rawData) {
      console.error(`No data received for ${symbol} ${expiry}`);
      return;
    }

    // Normalize the data
    const normalizedData = normalization.normalizeOptionChain(
      rawData,
      symbol,
      expiry
    );

    // Create snapshot
    const snapshot = await createSnapshot(normalizedData);

    // Detect regime
    const regimeDetection = require("../core/regimeDetection");
    const regime = await regimeDetection.detectRegime(symbol, normalizedData);

    // Update snapshot with regime
    await prisma.marketSnapshot.update({
      where: { id: snapshot.id },
      data: {
        regime: regime.type,
        regimeConfidence: regime.confidence,
      },
    });

    // Run feature engineering
    const featureEngineering = require("../core/featureEngineering");
    const features = featureEngineering.extractFeatures(normalizedData);

    // Run theories
    const confluenceEngine = require("../core/confluenceEngine");
    const confluence = await confluenceEngine.analyze(normalizedData, regime);

    // Publish to Redis for other services
    await publishToRedis(`snapshot:${symbol}`, {
      snapshotId: snapshot.id,
      symbol,
      expiry,
      timestamp: snapshot.timestamp,
      underlyingPrice: snapshot.underlyingPrice,
      regime,
      confluence,
    });

    // Emit via WebSocket
    if (ioInstance) {
      ioInstance.emit("snapshot", {
        snapshotId: snapshot.id,
        symbol,
        expiry,
        timestamp: snapshot.timestamp,
        underlyingPrice: snapshot.underlyingPrice,
        regime,
        confluence,
      });
    }

    console.log(
      `Processed snapshot for ${symbol} ${expiry} at ${new Date().toISOString()}`
    );
  } catch (error) {
    console.error(
      `Error processing option chain for ${symbol} ${expiry}:`,
      error
    );
  }
}

/**
 * Create a market snapshot
 * @param {Object} normalizedData - Normalized option chain data
 * @returns {Object} Created snapshot
 */
async function createSnapshot(normalizedData) {
  try {
    const { symbol, expiry, underlyingPrice, options } = normalizedData;

    // Create snapshot record
    const snapshot = await prisma.marketSnapshot.create({
      data: {
        symbol,
        expiry: new Date(expiry),
        timestamp: new Date(),
        underlyingPrice,
      },
    });

    // Create option data records
    const optionsData = options.map((option) => ({
      snapshotId: snapshot.id,
      strike: option.strike,
      type: option.type, // "CE" or "PE"
      ltp: option.ltp,
      bid: option.bid,
      ask: option.ask,
      spread: option.spread,
      volume: option.volume,
      volumeChange: option.volumeChange,
      openInterest: option.openInterest,
      oiChange: option.oiChange,
      impliedVol: option.impliedVol,
      delta: option.delta,
      gamma: option.gamma,
      theta: option.theta,
      vega: option.vega,
      liquidityScore: option.liquidityScore,
      isATM: option.isATM,
      distanceFromATM: option.distanceFromATM,
    }));

    await prisma.optionData.createMany({
      data: optionsData,
    });

    return snapshot;
  } catch (error) {
    console.error("Error creating snapshot:", error);
    throw error;
  }
}

/**
 * Stop the data ingestion process
 */
function stop() {
  // Clear all intervals
  for (const key in ingestionIntervals) {
    clearInterval(ingestionIntervals[key]);
  }

  ingestionIntervals = {};
  console.log("Data ingestion stopped");
}

module.exports = {
  start,
  stop,
  fetchAndProcessOptionChain,
};
