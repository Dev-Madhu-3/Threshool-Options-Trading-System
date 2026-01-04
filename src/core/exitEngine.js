// // src/core/exitEngine.js
// const { PrismaClient } = require("@prisma/client");
// const {
//   calculateDaysToExpiry,
//   calculateProbability,
// } = require("../utils/calculations");
// const executionEngine = require("./executionEngine");
// const loggingService = require("../services/loggingService");
// const { publishToRedis } = require("../config/redis");
// const temporalBuffer = require("./temporalBuffer");

// const prisma = new PrismaClient();

// /**
//  * Exit Engine with Exit Score Model
//  * Manages exit decisions for open trades based on edge decay
//  */
// class ExitEngine {
//   constructor() {
//     this.exitRules = {
//       // Profit target (percentage of entry price)
//       profitTarget: 0.5, // 50% of entry price

//       // Stop loss (percentage of entry price)
//       stopLoss: 0.8, // 80% of entry price

//       // Time-based exit (days before expiry)
//       timeExit: 3, // Exit 3 days before expiry

//       // Exit score threshold
//       exitScoreThreshold: 0.7, // Exit when edge decay score exceeds this

//       // IV stall threshold
//       ivStallThreshold: 0.05, // IV change less than 5% indicates stall

//       // Liquidity fade threshold
//       liquidityFadeThreshold: 0.3, // Liquidity drop of 30% indicates fade

//       // Time pressure threshold
//       timePressureThreshold: 0.5, // Time pressure factor

//       // OI unwind threshold
//       oiUnwindThreshold: 0.2, // OI change of -20% indicates unwind
//     };

//     this.isMonitoring = false;
//     this.monitoringInterval = null;
//   }

//   /**
//    * Start monitoring open positions
//    */
//   startMonitoring() {
//     if (this.isMonitoring) {
//       return;
//     }

//     this.isMonitoring = true;

//     // Check open positions every 5 minutes
//     this.monitoringInterval = setInterval(async () => {
//       await this.checkOpenPositions();
//     }, 5 * 60 * 1000);

//     console.log("Exit Engine monitoring started");
//   }

//   /**
//    * Stop monitoring open positions
//    */
//   stopMonitoring() {
//     if (!this.isMonitoring) {
//       return;
//     }

//     this.isMonitoring = false;

//     if (this.monitoringInterval) {
//       clearInterval(this.monitoringInterval);
//       this.monitoringInterval = null;
//     }

//     console.log("Exit Engine monitoring stopped");
//   }

//   /**
//    * Check all open positions for exit signals
//    */
//   async checkOpenPositions() {
//     try {
//       // Get all open trades
//       const openTrades = await prisma.trade.findMany({
//         where: {
//           status: "open",
//         },
//       });

//       for (const trade of openTrades) {
//         await this.checkTradeExit(trade);
//       }
//     } catch (error) {
//       console.error("Error checking open positions:", error);
//       await loggingService.logError("Exit Engine", error);
//     }
//   }

//   /**
//    * Check if a trade should be exited
//    * @param {Object} trade - Trade object
//    */
//   async checkTradeExit(trade) {
//     try {
//       // Get current option chain data
//       const currentSnapshot = await this.getCurrentSnapshot(
//         trade.symbol,
//         trade.expiry
//       );

//       if (!currentSnapshot) {
//         console.error(
//           `Could not get current snapshot for ${trade.symbol} ${trade.expiry}`
//         );
//         return;
//       }

//       // Calculate exit score
//       const exitScore = await this.calculateExitScore(trade, currentSnapshot);

//       // Check traditional exit conditions
//       const traditionalSignals = await this.evaluateTraditionalExitConditions(
//         trade,
//         currentSnapshot
//       );

//       // Determine if trade should be exited
//       const shouldExit = this.shouldExitTrade(exitScore, traditionalSignals);

//       if (shouldExit.exit) {
//         // Close the trade
//         const closeResult = await executionEngine.closeTrade(
//           trade.id,
//           shouldExit.reason
//         );

//         if (closeResult.success) {
//           // Log exit
//           await loggingService.logExit(trade, shouldExit.reason, {
//             exitScore,
//             traditionalSignals,
//           });

//           // Publish to Redis
//           await publishToRedis(`exit:${trade.symbol}`, {
//             tradeId: trade.id,
//             symbol: trade.symbol,
//             reason: shouldExit.reason,
//             exitScore,
//             traditionalSignals,
//           });

//           console.log(`Trade ${trade.id} exited: ${shouldExit.reason.type}`);
//         }
//       }
//     } catch (error) {
//       console.error(`Error checking exit for trade ${trade.id}:`, error);
//       await loggingService.logError("Exit Engine", error, { trade });
//     }
//   }

//   /**
//    * Calculate exit score based on edge decay
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {Object} Exit score components
//    */
//   async calculateExitScore(trade, currentSnapshot) {
//     try {
//       // Calculate individual components
//       const ivStallScore = await this.calculateIVStallScore(
//         trade,
//         currentSnapshot
//       );
//       const liquidityFadeScore = await this.calculateLiquidityFadeScore(
//         trade,
//         currentSnapshot
//       );
//       const timePressureScore = this.calculateTimePressureScore(
//         trade,
//         currentSnapshot
//       );
//       const oiUnwindScore = await this.calculateOIUnwindScore(
//         trade,
//         currentSnapshot
//       );

//       // Calculate weighted exit score
//       const weights = {
//         ivStall: 0.3,
//         liquidityFade: 0.2,
//         timePressure: 0.2,
//         oiUnwind: 0.3,
//       };

//       const exitScore =
//         ivStallScore * weights.ivStall +
//         liquidityFadeScore * weights.liquidityFade +
//         timePressureScore * weights.timePressure +
//         oiUnwindScore * weights.oiUnwind;

//       return {
//         total: exitScore,
//         ivStall: ivStallScore,
//         liquidityFade: liquidityFadeScore,
//         timePressure: timePressureScore,
//         oiUnwind: oiUnwindScore,
//         isTriggered: exitScore > this.exitRules.exitScoreThreshold,
//       };
//     } catch (error) {
//       console.error("Error calculating exit score:", error);
//       return {
//         total: 0,
//         ivStall: 0,
//         liquidityFade: 0,
//         timePressure: 0,
//         oiUnwind: 0,
//         isTriggered: false,
//         error: error.message,
//       };
//     }
//   }

//   /**
//    * Calculate IV stall score
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {number} IV stall score (0-1)
//    */
//   async calculateIVStallScore(trade, currentSnapshot) {
//     try {
//       // Get entry IV
//       const entryIV = await this.getEntryIV(trade);

//       // Get current IV
//       const currentIV = this.calculateAverageIV(currentSnapshot);

//       // Calculate IV change since entry
//       const ivChange = (currentIV - entryIV) / entryIV;

//       // Check if IV is stalling (not expanding as expected)
//       if (ivChange < this.exitRules.ivStallThreshold) {
//         // Calculate IV momentum using temporal buffer
//         const strike = trade.strikes[0].strike;
//         const type = trade.strikes[0].type;

//         // Get IV rate of change over different time windows
//         const ivRocShort = temporalBuffer.rateOfChange(
//           trade.symbol,
//           strike,
//           type,
//           60,
//           "iv"
//         ); // 1 minute
//         const ivRocMedium = temporalBuffer.rateOfChange(
//           trade.symbol,
//           strike,
//           type,
//           300,
//           "iv"
//         ); // 5 minutes

//         // Higher score if IV momentum is decreasing
//         const momentumDecay = ivRocShort < ivRocMedium ? 0.8 : 0.3;

//         // Higher score if IV is not expanding as expected
//         const expansionFailure = ivChange < 0 ? 0.8 : 0.2;

//         return Math.max(momentumDecay, expansionFailure);
//       }

//       return 0; // No IV stall
//     } catch (error) {
//       console.error("Error calculating IV stall score:", error);
//       return 0;
//     }
//   }

//   /**
//    * Calculate liquidity fade score
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {number} Liquidity fade score (0-1)
//    */
//   async calculateLiquidityFadeScore(trade, currentSnapshot) {
//     try {
//       // Get entry liquidity
//       const entryLiquidity = await this.getEntryLiquidity(trade);

//       // Get current liquidity
//       const currentLiquidity = this.calculateAverageLiquidity(currentSnapshot);

//       // Calculate liquidity change
//       const liquidityChange =
//         (entryLiquidity - currentLiquidity) / entryLiquidity;

//       // Higher score if liquidity is fading
//       if (liquidityChange > this.exitRules.liquidityFadeThreshold) {
//         return Math.min(1, liquidityChange * 2); // Scale up to make more meaningful
//       }

//       return 0; // No liquidity fade
//     } catch (error) {
//       console.error("Error calculating liquidity fade score:", error);
//       return 0;
//     }
//   }

//   /**
//    * Calculate time pressure score
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {number} Time pressure score (0-1)
//    */
//   calculateTimePressureScore(trade, currentSnapshot) {
//     try {
//       // Calculate days to expiry
//       const daysToExpiry = calculateDaysToExpiry(trade.expiry);

//       // Calculate time since entry
//       const daysSinceEntry =
//         (new Date() - new Date(trade.entryTime)) / (1000 * 60 * 60 * 24);

//       // Calculate time pressure based on days to expiry and days since entry
//       let timePressure = 0;

//       // Higher pressure closer to expiry
//       if (daysToExpiry <= 1) {
//         timePressure = 1.0;
//       } else if (daysToExpiry <= 3) {
//         timePressure = 0.8;
//       } else if (daysToExpiry <= 7) {
//         timePressure = 0.5;
//       } else if (daysToExpiry <= 14) {
//         timePressure = 0.3;
//       }

//       // Additional pressure if trade has been open for a while
//       if (daysSinceEntry > 7) {
//         timePressure = Math.min(1.0, timePressure + 0.2);
//       }

//       return timePressure;
//     } catch (error) {
//       console.error("Error calculating time pressure score:", error);
//       return 0;
//     }
//   }

//   /**
//    * Calculate OI unwind score
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {number} OI unwind score (0-1)
//    */
//   async calculateOIUnwindScore(trade, currentSnapshot) {
//     try {
//       // Get entry OI
//       const entryOI = await this.getEntryOI(trade);

//       // Get current OI
//       const currentOI = this.calculateTotalOI(currentSnapshot);

//       // Calculate OI change
//       const oiChange = (entryOI - currentOI) / entryOI;

//       // Higher score if OI is unwinding
//       if (oiChange > this.exitRules.oiUnwindThreshold) {
//         return Math.min(1, oiChange * 2); // Scale up to make more meaningful
//       }

//       return 0; // No OI unwind
//     } catch (error) {
//       console.error("Error calculating OI unwind score:", error);
//       return 0;
//     }
//   }

//   /**
//    * Evaluate traditional exit conditions
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {Object} Traditional exit signals
//    */
//   async evaluateTraditionalExitConditions(trade, currentSnapshot) {
//     try {
//       // Calculate current P&L
//       const currentPnL = await this.calculateCurrentPnL(trade, currentSnapshot);
//       const entryPrice = trade.entryPrice;

//       // Calculate P&L percentage
//       const pnlPercentage = currentPnL / entryPrice;

//       // Check profit target
//       const profitTarget = {
//         triggered: pnlPercentage >= this.exitRules.profitTarget,
//         value: pnlPercentage,
//         threshold: this.exitRules.profitTarget,
//         currentPnL,
//       };

//       // Check stop loss
//       const stopLoss = {
//         triggered: pnlPercentage <= -this.exitRules.stopLoss,
//         value: pnlPercentage,
//         threshold: -this.exitRules.stopLoss,
//         currentPnL,
//       };

//       // Check time exit
//       const daysToExpiry = calculateDaysToExpiry(trade.expiry);
//       const timeExit = {
//         triggered: daysToExpiry <= this.exitRules.timeExit,
//         value: daysToExpiry,
//         threshold: this.exitRules.timeExit,
//       };

//       return {
//         profitTarget,
//         stopLoss,
//         timeExit,
//       };
//     } catch (error) {
//       console.error("Error evaluating traditional exit conditions:", error);
//       return {
//         profitTarget: { triggered: false, error: error.message },
//         stopLoss: { triggered: false, error: error.message },
//         timeExit: { triggered: false, error: error.message },
//       };
//     }
//   }

//   /**
//    * Determine if a trade should be exited based on exit score and traditional signals
//    * @param {Object} exitScore - Exit score components
//    * @param {Object} traditionalSignals - Traditional exit signals
//    * @returns {Object} Exit decision
//    */
//   shouldExitTrade(exitScore, traditionalSignals) {
//     // Priority order for exit conditions
//     const exitPriority = [
//       "stopLoss", // Highest priority
//       "profitTarget",
//       "edgeDecay", // New exit score based condition
//       "timeExit", // Lowest priority
//     ];

//     // Check edge decay first (new logic)
//     if (exitScore.isTriggered) {
//       return {
//         exit: true,
//         reason: {
//           type: "EDGE_DECAY",
//           message: `Edge decay detected: exit score ${exitScore.total.toFixed(
//             2
//           )}`,
//           timestamp: new Date(),
//           details: {
//             exitScore,
//             dominantFactor: this.getDominantExitFactor(exitScore),
//           },
//         },
//         priority: 3,
//       };
//     }

//     // Check traditional exit conditions in priority order
//     for (const condition of exitPriority) {
//       if (condition === "edgeDecay") continue; // Already checked above

//       const signal = traditionalSignals[condition];

//       if (signal && signal.triggered) {
//         return {
//           exit: true,
//           reason: {
//             type: condition.toUpperCase(),
//             message: this.getExitMessage(condition, signal),
//             timestamp: new Date(),
//           },
//           priority: exitPriority.indexOf(condition),
//         };
//       }
//     }

//     // No exit conditions triggered
//     return {
//       exit: false,
//     };
//   }

//   /**
//    * Get dominant exit factor from exit score
//    * @param {Object} exitScore - Exit score components
//    * @returns {string} Dominant exit factor
//    */
//   getDominantExitFactor(exitScore) {
//     const factors = [
//       { name: "ivStall", score: exitScore.ivStall },
//       { name: "liquidityFade", score: exitScore.liquidityFade },
//       { name: "timePressure", score: exitScore.timePressure },
//       { name: "oiUnwind", score: exitScore.oiUnwind },
//     ];

//     factors.sort((a, b) => b.score - a.score);

//     return factors[0].name;
//   }

//   /**
//    * Get exit message for a condition
//    * @param {string} condition - Exit condition
//    * @param {Object} signal - Exit signal
//    * @returns {string} Exit message
//    */
//   getExitMessage(condition, signal) {
//     switch (condition) {
//       case "profitTarget":
//         return `Profit target reached: ${(signal.value * 100).toFixed(
//           2
//         )}% (target: ${(signal.threshold * 100).toFixed(2)}%)`;
//       case "stopLoss":
//         return `Stop loss triggered: ${(signal.value * 100).toFixed(
//           2
//         )}% (threshold: ${(signal.threshold * 100).toFixed(2)}%)`;
//       case "timeExit":
//         return `Time-based exit: ${signal.value} days to expiry (threshold: ${signal.threshold} days)`;
//       default:
//         return `Exit condition triggered: ${condition}`;
//     }
//   }

//   // ... rest of the methods remain the same

//   /**
//    * Get current snapshot for a symbol and expiry
//    * @param {string} symbol - Symbol
//    * @param {Date} expiry - Expiry date
//    * @returns {Object} Current snapshot
//    */
//   async getCurrentSnapshot(symbol, expiry) {
//     try {
//       const snapshot = await prisma.marketSnapshot.findFirst({
//         where: {
//           symbol,
//           expiry,
//         },
//         include: {
//           options: true,
//         },
//         orderBy: {
//           timestamp: "desc",
//         },
//       });

//       return snapshot;
//     } catch (error) {
//       console.error("Error getting current snapshot:", error);
//       return null;
//     }
//   }

//   /**
//    * Get entry IV for a trade
//    * @param {Object} trade - Trade object
//    * @returns {number} Entry IV
//    */
//   async getEntryIV(trade) {
//     try {
//       // Get the snapshot at trade entry time
//       const entrySnapshot = await prisma.marketSnapshot.findFirst({
//         where: {
//           symbol: trade.symbol,
//           expiry: trade.expiry,
//           timestamp: {
//             lte: trade.entryTime,
//           },
//         },
//         include: {
//           options: true,
//         },
//         orderBy: {
//           timestamp: "desc",
//         },
//       });

//       if (!entrySnapshot) {
//         return 0;
//       }

//       // Calculate average IV
//       return this.calculateAverageIV(entrySnapshot);
//     } catch (error) {
//       console.error("Error getting entry IV:", error);
//       return 0;
//     }
//   }

//   /**
//    * Get entry OI for a trade
//    * @param {Object} trade - Trade object
//    * @returns {number} Entry OI
//    */
//   async getEntryOI(trade) {
//     try {
//       // Get the snapshot at trade entry time
//       const entrySnapshot = await prisma.marketSnapshot.findFirst({
//         where: {
//           symbol: trade.symbol,
//           expiry: trade.expiry,
//           timestamp: {
//             lte: trade.entryTime,
//           },
//         },
//         include: {
//           options: true,
//         },
//         orderBy: {
//           timestamp: "desc",
//         },
//       });

//       if (!entrySnapshot) {
//         return 0;
//       }

//       // Calculate total OI
//       return this.calculateTotalOI(entrySnapshot);
//     } catch (error) {
//       console.error("Error getting entry OI:", error);
//       return 0;
//     }
//   }

//   /**
//    * Get entry liquidity for a trade
//    * @param {Object} trade - Trade object
//    * @returns {number} Entry liquidity
//    */
//   async getEntryLiquidity(trade) {
//     try {
//       // Get the snapshot at trade entry time
//       const entrySnapshot = await prisma.marketSnapshot.findFirst({
//         where: {
//           symbol: trade.symbol,
//           expiry: trade.expiry,
//           timestamp: {
//             lte: trade.entryTime,
//           },
//         },
//         include: {
//           options: true,
//         },
//         orderBy: {
//           timestamp: "desc",
//         },
//       });

//       if (!entrySnapshot) {
//         return 0;
//       }

//       // Calculate average liquidity
//       return this.calculateAverageLiquidity(entrySnapshot);
//     } catch (error) {
//       console.error("Error getting entry liquidity:", error);
//       return 0;
//     }
//   }

//   /**
//    * Calculate current P&L for a trade
//    * @param {Object} trade - Trade object
//    * @param {Object} currentSnapshot - Current market snapshot
//    * @returns {number} Current P&L
//    */
//   async calculateCurrentPnL(trade, currentSnapshot) {
//     try {
//       // This is a simplified implementation
//       // In practice, you would calculate the actual mark-to-market value

//       const { strikes, type, quantity, entryPrice } = trade;
//       const { options } = currentSnapshot;

//       let currentValue = 0;

//       if (type === "single") {
//         // Single option
//         const strike = strikes[0];
//         const option = options.find(
//           (opt) => opt.strike === strike.strike && opt.type === strike.type
//         );

//         if (option) {
//           const midPrice = (option.bid + option.ask) / 2;
//           currentValue = midPrice * quantity * 100; // 100 shares per contract
//         }
//       } else if (type === "spread") {
//         // Spread
//         for (const strike of strikes) {
//           const option = options.find(
//             (opt) => opt.strike === strike.strike && opt.type === strike.type
//           );

//           if (option) {
//             const midPrice = (option.bid + option.ask) / 2;
//             const multiplier = strike.action === "buy" ? 1 : -1;
//             currentValue += multiplier * midPrice * quantity * 100;
//           }
//         }
//       }

//       // Calculate P&L
//       const entryCost = entryPrice * quantity;
//       const pnl = currentValue - entryCost;

//       return pnl;
//     } catch (error) {
//       console.error("Error calculating current P&L:", error);
//       return 0;
//     }
//   }

//   /**
//    * Calculate average IV
//    * @param {Object} snapshot - Market snapshot
//    * @returns {number} Average IV
//    */
//   calculateAverageIV(snapshot) {
//     if (!snapshot || !snapshot.options || snapshot.options.length === 0) {
//       return 0;
//     }

//     const totalIV = snapshot.options.reduce(
//       (sum, opt) => sum + opt.impliedVol,
//       0
//     );
//     return totalIV / snapshot.options.length;
//   }

//   /**
//    * Calculate total OI
//    * @param {Object} snapshot - Market snapshot
//    * @returns {number} Total OI
//    */
//   calculateTotalOI(snapshot) {
//     if (!snapshot || !snapshot.options || snapshot.options.length === 0) {
//       return 0;
//     }

//     return snapshot.options.reduce((sum, opt) => sum + opt.openInterest, 0);
//   }

//   /**
//    * Calculate average liquidity
//    * @param {Object} snapshot - Market snapshot
//    * @returns {number} Average liquidity
//    */
//   calculateAverageLiquidity(snapshot) {
//     if (!snapshot || !snapshot.options || snapshot.options.length === 0) {
//       return 0;
//     }

//     const totalLiquidity = snapshot.options.reduce(
//       (sum, opt) => sum + opt.liquidityScore,
//       0
//     );
//     return totalLiquidity / snapshot.options.length;
//   }
// }

// module.exports = new ExitEngine();


// src/core/exitEngine.js (updated with edge half-life)

/**
 * Check if a trade should be exited based on edge half-life
 * @param {Object} trade - Trade object
 * @param {Object} currentSnapshot - Current market snapshot
 * @returns {Object} Exit decision
 */
async function checkEdgeHalfLife(trade, currentSnapshot) {
  try {
    // Calculate days since entry
    const daysSinceEntry = (new Date() - new Date(trade.entryTime)) / (1000 * 60 * 60 * 24);
    
    // Get expected hold time from trade intent
    const tradeIntent = await tradeIntentLogger.getTradeIntent(trade.id);
    const expectedHoldTime = tradeIntent ? tradeIntent.expectedHoldTime : 7; // Default 7 days
    
    // Calculate edge half-life (half of expected hold time)
    const edgeHalfLife = expectedHoldTime / 2;
    
    // Check if trade has exceeded half-life
    if (daysSinceEntry > edgeHalfLife) {
      // Calculate current P&L
      const currentPnL = await this.calculateCurrentPnL(trade, currentSnapshot);
      
      // Exit if in profit or small loss
      if (currentPnL >= 0 || currentPnL > -trade.expectedRisk * 0.2) {
        return {
          shouldExit: true,
          reason: {
            type: 'EDGE_HALF_LIFE',
            message: `Trade exceeded edge half-life (${edgeHalfLife.toFixed(1)} days). Current P&L: ${currentPnL.toFixed(2)}`,
            daysSinceEntry,
            edgeHalfLife,
            currentPnL
          }
        };
      }
    }
    
    return { shouldExit: false };
  } catch (error) {
    console.error('Error checking edge half-life:', error);
    return { shouldExit: false, error: error.message };
  }
}

/**
 * Determine if a trade should be exited
 * @param {Object} exitScore - Exit score components
 * @param {Object} traditionalSignals - Traditional exit signals
 * @param {Object} edgeHalfLifeCheck - Edge half-life check
 * @returns {Object} Exit decision
 */
function shouldExitTrade(exitScore, traditionalSignals, edgeHalfLifeCheck) {
  // Priority order for exit conditions
  const exitPriority = [
    'stopLoss', // Highest priority
    'edgeHalfLife', // New high-priority condition
    'profitTarget',
    'edgeDecay',
    'timeExit' // Lowest priority
  ];
  
  // Check edge half-life first (new logic)
  if (edgeHalfLifeCheck.shouldExit) {
    return {
      exit: true,
      reason: edgeHalfLifeCheck.reason,
      priority: 2
    };
  }
  
  // Check edge decay
  if (exitScore.isTriggered) {
    return {
      exit: true,
      reason: {
        type: 'EDGE_DECAY',
        message: `Edge decay detected: exit score ${exitScore.total.toFixed(2)}`,
        timestamp: new Date(),
        details: {
          exitScore,
          dominantFactor: this.getDominantExitFactor(exitScore)
        }
      },
      priority: 4
    };
  }
  
  // Check traditional exit conditions in priority order
  for (const condition of exitPriority) {
    if (condition === 'edgeHalfLife' || condition === 'edgeDecay') continue; // Already checked above
    
    const signal = traditionalSignals[condition];
    
    if (signal && signal.triggered) {
      return {
        exit: true,
        reason: {
          type: condition.toUpperCase(),
          message: this.getExitMessage(condition, signal),
          timestamp: new Date()
        },
        priority: exitPriority.indexOf(condition)
      };
    }
  }
  
  // No exit conditions triggered
  return {
    exit: false
  };
}