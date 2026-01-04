// src/core/featureEngineering.js
const { PrismaClient } = require("@prisma/client");
const {
  calculateLiquidity,
  calculateMidPrice,
} = require("../utils/calculations");

const prisma = new PrismaClient();

// src/core/featureEngineering.js

/**
 * Extract features from a market snapshot
 * @param {Object} snapshot - Market snapshot with options
 * @returns {Object} Extracted features
 */
function extractFeaturesFromSnapshot(snapshot) {
  if (!snapshot || !snapshot.options || snapshot.options.length === 0) {
    return {};
  }
  
  const { symbol, timestamp, expiry, underlyingPrice, options } = snapshot;
  
  // Separate calls and puts
  const calls = options.filter(opt => opt.type === 'CE');
  const puts = options.filter(opt => opt.type === 'PE');
  
  // Calculate basic statistics
  const features = {
    symbol,
    timestamp,
    expiry,
    underlyingPrice,
    
    // IV features
    avgIV: calculateAverageIV(options),
    ivSkew: calculateIVSkew(calls, puts),
    ivTermStructure: calculateIVTermStructure(options),
    ivPercentile: calculateIVPercentile(snapshot),
    
    // OI features
    totalOI: calculateTotalOI(options),
    oiDistribution: calculateOIDistribution(options),
    oiChange: calculateOIChange(options),
    
    // Volume features
    totalVolume: calculateTotalVolume(options),
    volumeOIRatio: calculateVolumeOIRatio(options),
    volumeDistribution: calculateVolumeDistribution(options),
    volumeChange: calculateVolumeChange(options),
    
    // Liquidity features
    avgLiquidity: calculateAverageLiquidity(options),
    liquiditySkew: calculateLiquiditySkew(calls, puts),
    
    // Gamma features
    netGamma: calculateNetGamma(options),
    gammaExposure: calculateGammaExposure(options),
    
    // Strike features
    maxOIStrike: findMaxOIStrike(options),
    maxVolumeStrike: findMaxVolumeStrike(options),
    strikeMigration: calculateStrikeMigration(snapshot),
    
    // ATM features
    atmStrike: findATMStrike(options, underlyingPrice),
    atmIV: calculateATMIV(options, underlyingPrice),
    atmOI: calculateATMOI(options, underlyingPrice),
    
    // Spread features
    avgSpread: calculateAverageSpread(options),
    spreadSkew: calculateSpreadSkew(calls, puts)
  };
  
  return features;
}


/**
 * Extract features from option chain data
 * @param {Object} optionChain - Option chain data
 * @returns {Object} Extracted features
 */
function extractFeatures(optionChain) {
  if (
    !optionChain ||
    !optionChain.options ||
    optionChain.options.length === 0
  ) {
    return {};
  }

  const { symbol, timestamp, expiry, spotPrice, options } = optionChain;

  // Separate calls and puts
  const calls = options.filter((opt) => opt.type === "call");
  const puts = options.filter((opt) => opt.type === "put");

  // Calculate basic statistics
  const features = {
    symbol,
    timestamp,
    expiry,
    spotPrice,

    // IV features
    avgIV: calculateAverageIV(options),
    ivSkew: calculateIVSkew(calls, puts),
    ivTermStructure: calculateIVTermStructure(options),
    ivPercentile: calculateIVPercentile(options),

    // OI features
    totalOI: calculateTotalOI(options),
    oiDistribution: calculateOIDistribution(options),
    oiChange: calculateOIChange(options),

    // Volume features
    totalVolume: calculateTotalVolume(options),
    volumeOIRatio: calculateVolumeOIRatio(options),
    volumeDistribution: calculateVolumeDistribution(options),

    // Liquidity features
    avgLiquidity: calculateAverageLiquidity(options),
    liquiditySkew: calculateLiquiditySkew(calls, puts),

    // Gamma features
    netGamma: calculateNetGamma(options),
    gammaExposure: calculateGammaExposure(options),

    // Strike features
    maxOIStrike: findMaxOIStrike(options),
    maxVolumeStrike: findMaxVolumeStrike(options),
    strikeMigration: calculateStrikeMigration(options),
  };

  return features;
}

/**
 * Calculate average IV across options
 * @param {Array} options - Array of option data
 * @returns {number} Average IV
 */
function calculateAverageIV(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  const totalIV = options.reduce((sum, opt) => sum + opt.impliedVol, 0);
  return totalIV / options.length;
}

/**
 * Calculate IV skew between calls and puts
 * @param {Array} calls - Array of call options
 * @param {Array} puts - Array of put options
 * @returns {number} IV skew
 */
function calculateIVSkew(calls, puts) {
  if (!calls || calls.length === 0 || !puts || puts.length === 0) {
    return 0;
  }

  const avgCallIV =
    calls.reduce((sum, opt) => sum + opt.impliedVol, 0) / calls.length;
  const avgPutIV =
    puts.reduce((sum, opt) => sum + opt.impliedVol, 0) / puts.length;

  return avgCallIV - avgPutIV;
}

/**
 * Calculate IV term structure
 * @param {Array} options - Array of option data
 * @returns {number} IV term structure
 */
function calculateIVTermStructure(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Group options by expiry
  const expiries = {};
  for (const opt of options) {
    if (!expiries[opt.expiry]) {
      expiries[opt.expiry] = [];
    }
    expiries[opt.expiry].push(opt.impliedVol);
  }

  // Calculate average IV for each expiry
  const expiryIVs = [];
  for (const expiry in expiries) {
    const avgIV =
      expiries[expiry].reduce((sum, iv) => sum + iv, 0) /
      expiries[expiry].length;
    expiryIVs.push({ expiry: new Date(expiry), iv: avgIV });
  }

  // Sort by expiry
  expiryIVs.sort((a, b) => a.expiry - b.expiry);

  // Calculate term structure as slope of IV vs. time to expiry
  if (expiryIVs.length < 2) {
    return 0;
  }

  const now = new Date();
  const n = expiryIVs.length;
  const x = expiryIVs.map(
    (item) => (item.expiry - now) / (1000 * 60 * 60 * 24)
  ); // Days to expiry
  const y = expiryIVs.map((item) => item.iv);

  const sumX = x.reduce((sum, val) => sum + val, 0);
  const sumY = y.reduce((sum, val) => sum + val, 0);
  const sumXY = x.reduce((sum, val, i) => sum + val * y[i], 0);
  const sumXX = x.reduce((sum, val) => sum + val * val, 0);

  const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);

  return slope;
}

/**
 * Calculate IV percentile
 * @param {Array} options - Array of option data
 * @returns {number} IV percentile
 */
async function calculateIVPercentile(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Get historical IV data
  const historicalIV = await getHistoricalIV(options[0].symbol);

  if (!historicalIV || historicalIV.length === 0) {
    return 50; // Default to middle percentile
  }

  // Calculate current average IV
  const currentAvgIV = calculateAverageIV(options);

  // Sort historical IV values
  historicalIV.sort((a, b) => a - b);

  // Find percentile of current IV
  let percentile = 0;
  for (let i = 0; i < historicalIV.length; i++) {
    if (currentAvgIV <= historicalIV[i]) {
      percentile = (i / historicalIV.length) * 100;
      break;
    }
  }

  return percentile;
}

/**
 * Get historical IV data
 * @param {string} symbol - Symbol
 * @returns {Array} Historical IV values
 */
async function getHistoricalIV(symbol) {
  try {
    // Get historical option chains from database
    const historicalChains = await prisma.optionChain.findMany({
      where: {
        symbol,
        timestamp: {
          gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000), // Last 90 days
        },
      },
      include: {
        options: true,
      },
      orderBy: {
        timestamp: "asc",
      },
    });

    // Extract average IV for each chain
    const historicalIV = [];
    for (const chain of historicalChains) {
      if (chain.options && chain.options.length > 0) {
        const avgIV =
          chain.options.reduce((sum, opt) => sum + opt.impliedVol, 0) /
          chain.options.length;
        historicalIV.push(avgIV);
      }
    }

    return historicalIV;
  } catch (error) {
    console.error("Error getting historical IV:", error);
    return [];
  }
}

/**
 * Calculate total OI across options
 * @param {Array} options - Array of option data
 * @returns {number} Total OI
 */
function calculateTotalOI(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  return options.reduce((sum, opt) => sum + opt.openInterest, 0);
}

/**
 * Calculate OI distribution across strikes
 * @param {Array} options - Array of option data
 * @returns {Object} OI distribution
 */
function calculateOIDistribution(options) {
  if (!options || options.length === 0) {
    return {};
  }

  // Group OI by strike
  const strikeOI = {};
  for (const opt of options) {
    if (!strikeOI[opt.strike]) {
      strikeOI[opt.strike] = 0;
    }
    strikeOI[opt.strike] += opt.openInterest;
  }

  // Find strikes with highest OI
  const sortedStrikes = Object.keys(strikeOI).sort(
    (a, b) => strikeOI[b] - strikeOI[a]
  );

  return {
    strikeOI,
    topStrikes: sortedStrikes.slice(0, 5), // Top 5 strikes
    concentration: calculateConcentration(Object.values(strikeOI)),
  };
}

/**
 * Calculate concentration of values (Herfindahl-Hirschman Index)
 * @param {Array} values - Array of values
 * @returns {number} Concentration index (0-1)
 */
function calculateConcentration(values) {
  if (!values || values.length === 0) {
    return 0;
  }

  const total = values.reduce((sum, val) => sum + val, 0);
  if (total === 0) {
    return 0;
  }

  const shares = values.map((val) => val / total);
  const hhi = shares.reduce((sum, share) => sum + share * share, 0);

  return hhi;
}

/**
 * Calculate OI change
 * @param {Array} options - Array of option data
 * @returns {number} OI change
 */
async function calculateOIChange(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Get previous day's OI
  const symbol = options[0].symbol;
  const previousDay = new Date(Date.now() - 24 * 60 * 60 * 1000);

  try {
    const previousChain = await prisma.optionChain.findFirst({
      where: {
        symbol,
        timestamp: {
          lt: new Date(),
          gte: previousDay,
        },
      },
      include: {
        options: true,
      },
      orderBy: {
        timestamp: "desc",
      },
    });

    if (!previousChain || !previousChain.options) {
      return 0;
    }

    // Calculate current and previous total OI
    const currentOI = calculateTotalOI(options);
    const previousOI = calculateTotalOI(previousChain.options);

    // Calculate percentage change
    if (previousOI === 0) {
      return 0;
    }

    return ((currentOI - previousOI) / previousOI) * 100;
  } catch (error) {
    console.error("Error calculating OI change:", error);
    return 0;
  }
}

/**
 * Calculate total volume across options
 * @param {Array} options - Array of option data
 * @returns {number} Total volume
 */
function calculateTotalVolume(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  return options.reduce((sum, opt) => sum + opt.volume, 0);
}

/**
 * Calculate volume to OI ratio
 * @param {Array} options - Array of option data
 * @returns {number} Volume to OI ratio
 */
function calculateVolumeOIRatio(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  const totalVolume = calculateTotalVolume(options);
  const totalOI = calculateTotalOI(options);

  if (totalOI === 0) {
    return 0;
  }

  return totalVolume / totalOI;
}

/**
 * Calculate volume distribution across strikes
 * @param {Array} options - Array of option data
 * @returns {Object} Volume distribution
 */
function calculateVolumeDistribution(options) {
  if (!options || options.length === 0) {
    return {};
  }

  // Group volume by strike
  const strikeVolume = {};
  for (const opt of options) {
    if (!strikeVolume[opt.strike]) {
      strikeVolume[opt.strike] = 0;
    }
    strikeVolume[opt.strike] += opt.volume;
  }

  // Find strikes with highest volume
  const sortedStrikes = Object.keys(strikeVolume).sort(
    (a, b) => strikeVolume[b] - strikeVolume[a]
  );

  return {
    strikeVolume,
    topStrikes: sortedStrikes.slice(0, 5), // Top 5 strikes
    concentration: calculateConcentration(Object.values(strikeVolume)),
  };
}

/**
 * Calculate average liquidity across options
 * @param {Array} options - Array of option data
 * @returns {number} Average liquidity
 */
function calculateAverageLiquidity(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  const totalLiquidity = options.reduce((sum, opt) => sum + opt.liquidity, 0);
  return totalLiquidity / options.length;
}

/**
 * Calculate liquidity skew between calls and puts
 * @param {Array} calls - Array of call options
 * @param {Array} puts - Array of put options
 * @returns {number} Liquidity skew
 */
function calculateLiquiditySkew(calls, puts) {
  if (!calls || calls.length === 0 || !puts || puts.length === 0) {
    return 0;
  }

  const avgCallLiquidity =
    calls.reduce((sum, opt) => sum + opt.liquidity, 0) / calls.length;
  const avgPutLiquidity =
    puts.reduce((sum, opt) => sum + opt.liquidity, 0) / puts.length;

  return avgCallLiquidity - avgPutLiquidity;
}

/**
 * Calculate net gamma across options
 * @param {Array} options - Array of option data
 * @returns {number} Net gamma
 */
function calculateNetGamma(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Calculate gamma exposure for each option
  let netGamma = 0;
  for (const opt of options) {
    // Gamma exposure = gamma * openInterest * 100 (assuming 100 shares per contract)
    const gammaExposure = opt.gamma * opt.openInterest * 100;

    // Add for calls, subtract for puts
    if (opt.type === "call") {
      netGamma += gammaExposure;
    } else {
      netGamma -= gammaExposure;
    }
  }

  return netGamma;
}

/**
 * Calculate gamma exposure at different strikes
 * @param {Array} options - Array of option data
 * @returns {Object} Gamma exposure by strike
 */
function calculateGammaExposure(options) {
  if (!options || options.length === 0) {
    return {};
  }

  // Group gamma exposure by strike
  const strikeGamma = {};
  for (const opt of options) {
    if (!strikeGamma[opt.strike]) {
      strikeGamma[opt.strike] = 0;
    }

    // Gamma exposure = gamma * openInterest * 100 (assuming 100 shares per contract)
    const gammaExposure = opt.gamma * opt.openInterest * 100;

    // Add for calls, subtract for puts
    if (opt.type === "call") {
      strikeGamma[opt.strike] += gammaExposure;
    } else {
      strikeGamma[opt.strike] -= gammaExposure;
    }
  }

  // Find strikes with highest gamma exposure
  const sortedStrikes = Object.keys(strikeGamma).sort(
    (a, b) => Math.abs(strikeGamma[b]) - Math.abs(strikeGamma[a])
  );

  return {
    strikeGamma,
    topStrikes: sortedStrikes.slice(0, 5), // Top 5 strikes
    netGamma: Object.values(strikeGamma).reduce((sum, val) => sum + val, 0),
  };
}

/**
 * Find strike with maximum OI
 * @param {Array} options - Array of option data
 * @returns {number} Strike with maximum OI
 */
function findMaxOIStrike(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Group OI by strike
  const strikeOI = {};
  for (const opt of options) {
    if (!strikeOI[opt.strike]) {
      strikeOI[opt.strike] = 0;
    }
    strikeOI[opt.strike] += opt.openInterest;
  }

  // Find strike with maximum OI
  let maxOI = 0;
  let maxOIStrike = 0;

  for (const strike in strikeOI) {
    if (strikeOI[strike] > maxOI) {
      maxOI = strikeOI[strike];
      maxOIStrike = parseFloat(strike);
    }
  }

  return maxOIStrike;
}

/**
 * Find strike with maximum volume
 * @param {Array} options - Array of option data
 * @returns {number} Strike with maximum volume
 */
function findMaxVolumeStrike(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Group volume by strike
  const strikeVolume = {};
  for (const opt of options) {
    if (!strikeVolume[opt.strike]) {
      strikeVolume[opt.strike] = 0;
    }
    strikeVolume[opt.strike] += opt.volume;
  }

  // Find strike with maximum volume
  let maxVolume = 0;
  let maxVolumeStrike = 0;

  for (const strike in strikeVolume) {
    if (strikeVolume[strike] > maxVolume) {
      maxVolume = strikeVolume[strike];
      maxVolumeStrike = parseFloat(strike);
    }
  }

  return maxVolumeStrike;
}

/**
 * Calculate strike migration
 * @param {Array} options - Array of option data
 * @returns {number} Strike migration
 */
async function calculateStrikeMigration(options) {
  if (!options || options.length === 0) {
    return 0;
  }

  // Get previous day's option chain
  const symbol = options[0].symbol;
  const previousDay = new Date(Date.now() - 24 * 60 * 60 * 1000);

  try {
    const previousChain = await prisma.optionChain.findFirst({
      where: {
        symbol,
        timestamp: {
          lt: new Date(),
          gte: previousDay,
        },
      },
      include: {
        options: true,
      },
      orderBy: {
        timestamp: "desc",
      },
    });

    if (!previousChain || !previousChain.options) {
      return 0;
    }

    // Find current and previous max OI strikes
    const currentMaxOIStrike = findMaxOIStrike(options);
    const previousMaxOIStrike = findMaxOIStrike(previousChain.options);

    // Calculate migration as percentage of spot price
    const spotPrice = options[0].spotPrice || 0;
    if (spotPrice === 0) {
      return 0;
    }

    return ((currentMaxOIStrike - previousMaxOIStrike) / spotPrice) * 100;
  } catch (error) {
    console.error("Error calculating strike migration:", error);
    return 0;
  }
}


module.exports = {
  extractFeaturesFromSnapshot
};
