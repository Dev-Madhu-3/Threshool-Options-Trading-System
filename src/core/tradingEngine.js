// // src/core/tradingEngine.js
// const { PrismaClient } = require("@prisma/client");
// const snapshotManager = require("../data/snapshotManager");
// const { EXECUTION_MODES } = require("../utils/constants");
// const dataIngestion = require("../data/dataIngestion");
// const regimeDetection = require("./regimeDetection");
// const featureEngineering = require("./featureEngineering");
// const confluenceEngine = require("./confluenceEngine");
// const tradeQualification = require("./tradeQualification");
// const strikeSelection = require("./strikeSelection");
// const riskRewardEngine = require("./riskRewardEngine");
// const executionEngine = require("./executionEngine");
// const exitEngine = require("./exitEngine");
// const loggingService = require("../services/loggingService");
// const { subscribeToRedis } = require("../config/redis");

// const prisma = new PrismaClient();

// /**
//  * Trading Engine
//  * Orchestrates the entire trading pipeline
//  */
// class TradingEngine {
//   constructor() {
//     this.isRunning = false;
//     this.symbols = [];
//   }

//   /**
//    * Start the trading engine
//    * @param {Object} io - Socket.io instance
//    * @param {Object} prismaClient - Prisma client
//    * @param {Object} redisClient - Redis client
//    */
//   async start(io, prismaClient, redisClient) {
//     if (this.isRunning) {
//       return;
//     }

//     this.io = io;
//     this.prisma = prismaClient || prisma;
//     this.redis = redisClient;

//     // Get symbols to trade
//     this.symbols = process.env.TRADING_SYMBOLS
//       ? process.env.TRADING_SYMBOLS.split(",")
//       : ["NIFTY", "BANKNIFTY"];

//     // Start data ingestion
//     dataIngestion.start(io);

//     // Start exit engine monitoring
//     exitEngine.startMonitoring();

//     // Subscribe to Redis channels
//     await this.setupRedisSubscriptions();

//     this.isRunning = true;

//     // Log start
//     await loggingService.logEvent("Trading Engine Started", {
//       symbols: this.symbols,
//       executionMode: executionEngine.getExecutionMode(),
//     });

//     console.log("Trading Engine started");
//   }

//   /**
//    * Stop the trading engine
//    */
//   async stop() {
//     if (!this.isRunning) {
//       return;
//     }

//     // Stop data ingestion
//     dataIngestion.stop();

//     // Stop exit engine monitoring
//     exitEngine.stopMonitoring();

//     this.isRunning = false;

//     // Log stop
//     await loggingService.logEvent("Trading Engine Stopped", {});

//     console.log("Trading Engine stopped");
//   }

//   /**
//    * Setup Redis subscriptions
//    */
//   async setupRedisSubscriptions() {
//     // Subscribe to snapshot updates
//     await subscribeToRedis("snapshot:*", async (channel, message) => {
//       const symbol = channel.split(":")[1];
//       await this.processSnapshot(symbol, JSON.parse(message));
//     });
//   }

//   /**
//    * Process a market snapshot
//    * @param {string} symbol - Symbol
//    * @param {Object} snapshotData - Snapshot data
//    */
//   async processSnapshot(symbol, snapshotData) {
//     try {
//       console.log(
//         `Processing snapshot for ${symbol} at ${new Date().toISOString()}`
//       );

//       const { snapshotId, regime, confluence } = snapshotData;

//       // Get the full snapshot from database
//       const snapshot = await this.prisma.marketSnapshot.findUnique({
//         where: { id: snapshotId },
//         include: {
//           options: true,
//         },
//       });

//       if (!snapshot) {
//         console.error(`Snapshot not found: ${snapshotId}`);
//         return;
//       }

//       // Run feature engineering
//       const features = featureEngineering.extractFeaturesFromSnapshot(snapshot);

//       // Qualify trade
//       const qualification = await tradeQualification.qualifyTrade(
//         confluence,
//         snapshot,
//         regime
//       );

//       // If trade is qualified, select strikes and calculate risk-reward
//       if (qualification.isQualified) {
//         // Select strikes
//         const strikeSelectionResult = strikeSelection.selectStrikes(
//           snapshot,
//           qualification.tradeDirection,
//           confluence
//         );

//         if (strikeSelectionResult.success) {
//           // Calculate risk-reward
//           const trade = {
//             type: "single",
//             strikes: [
//               {
//                 strike: strikeSelectionResult.strike,
//                 type: strikeSelectionResult.type,
//               },
//             ],
//             quantity: null, // Will be determined by risk-reward engine
//             selectionReason: strikeSelectionResult.selectionReason,
//           };

//           const riskReward = await riskRewardEngine.calculateRiskReward(
//             trade,
//             snapshot,
//             confluence,
//             regime
//           );

//           // Execute trade if risk-reward is acceptable
//           if (riskReward.isAcceptable) {
//             const executionResult = await executionEngine.executeTrade(
//               trade,
//               snapshot,
//               confluence,
//               riskReward
//             );

//             // Update trade record with snapshot ID
//             if (executionResult.success) {
//               // This would be done inside the execution engine
//               // but we're noting it here for clarity
//             }

//             // Emit trade event
//             if (this.io) {
//               this.io.emit("trade", {
//                 symbol,
//                 trade,
//                 riskReward,
//                 execution: executionResult,
//                 timestamp: new Date(),
//               });
//             }

//             // Log trade
//             await loggingService.logEvent("Trade Executed", {
//               symbol,
//               trade,
//               riskReward,
//               execution: executionResult,
//             });
//           } else {
//             // Log rejected trade
//             await loggingService.logEvent("Trade Rejected", {
//               symbol,
//               trade,
//               riskReward,
//               reason: "Risk-reward ratio not acceptable",
//             });
//           }
//         } else {
//           // Log strike selection failure
//           await loggingService.logEvent("Strike Selection Failed", {
//             symbol,
//             reason: strikeSelectionResult.reason,
//           });
//         }
//       }

//       // Emit analysis event
//       if (this.io) {
//         this.io.emit("analysis", {
//           symbol,
//           snapshotId,
//           regime,
//           confluence,
//           qualification,
//           features,
//           timestamp: new Date(),
//         });
//       }

//       console.log(`Processed snapshot for ${symbol} successfully`);
//     } catch (error) {
//       console.error(`Error processing snapshot for ${symbol}:`, error);
//       await loggingService.logError("Trading Engine", error, {
//         symbol,
//         snapshotData,
//       });
//     }
//   }

//   /**
//    * Start the trading engine
//    * @param {Object} io - Socket.io instance
//    * @param {Object} prismaClient - Prisma client
//    * @param {Object} redisClient - Redis client
//    */
//   async start(io, prismaClient, redisClient) {
//     if (this.isRunning) {
//       return;
//     }

//     this.io = io;
//     this.prisma = prismaClient || prisma;
//     this.redis = redisClient;

//     // Get symbols to trade
//     this.symbols = process.env.TRADING_SYMBOLS
//       ? process.env.TRADING_SYMBOLS.split(",")
//       : ["SPY", "QQQ"];

//     // Start exit engine monitoring
//     exitEngine.startMonitoring();

//     // Subscribe to Redis channels
//     await this.setupRedisSubscriptions();

//     // Start processing interval
//     this.processingInterval = setInterval(async () => {
//       await this.processSymbols();
//     }, process.env.PROCESSING_INTERVAL || 60000); // Process every minute by default

//     this.isRunning = true;

//     // Log start
//     await loggingService.logEvent("Trading Engine Started", {
//       symbols: this.symbols,
//       processingInterval: process.env.PROCESSING_INTERVAL || 60000,
//     });

//     console.log("Trading Engine started");
//   }

//   /**
//    * Stop the trading engine
//    */
//   async stop() {
//     if (!this.isRunning) {
//       return;
//     }

//     // Stop exit engine monitoring
//     exitEngine.stopMonitoring();

//     // Clear processing interval
//     if (this.processingInterval) {
//       clearInterval(this.processingInterval);
//       this.processingInterval = null;
//     }

//     this.isRunning = false;

//     // Log stop
//     await loggingService.logEvent("Trading Engine Stopped", {});

//     console.log("Trading Engine stopped");
//   }

//   /**
//    * Setup Redis subscriptions
//    */
//   async setupRedisSubscriptions() {
//     // Subscribe to option chain updates
//     await subscribeToRedis("option-chain:*", async (channel, message) => {
//       const symbol = channel.split(":")[1];
//       await this.processSymbol(symbol, JSON.parse(message));
//     });
//   }

//   /**
//    * Process all symbols
//    */
//   async processSymbols() {
//     if (!this.isRunning) {
//       return;
//     }

//     for (const symbol of this.symbols) {
//       try {
//         // Get the most recent option chain for the symbol
//         const optionChain = await this.getLatestOptionChain(symbol);

//         if (optionChain) {
//           await this.processSymbol(symbol, optionChain);
//         }
//       } catch (error) {
//         console.error(`Error processing symbol ${symbol}:`, error);
//         await loggingService.logError("Trading Engine", error, { symbol });
//       }
//     }
//   }

//   /**
//    * Process a single symbol
//    * @param {string} symbol - Symbol to process
//    * @param {Object} optionChain - Option chain data
//    */
//   async processSymbol(symbol, optionChain) {
//     try {
//       console.log(`Processing ${symbol} at ${new Date().toISOString()}`);

//       // Normalize data
//       const normalizedData = normalization.normalizeOptionChain(optionChain);

//       // Detect regime
//       const regime = await regimeDetection.detectRegime(symbol, normalizedData);

//       // Extract features
//       const features = featureEngineering.extractFeatures(normalizedData);

//       // Run theories and confluence engine
//       const confluence = await confluenceEngine.analyze(normalizedData, regime);

//       // Qualify trade
//       const qualification = await tradeQualification.qualifyTrade(
//         confluence,
//         normalizedData,
//         regime
//       );

//       // If trade is qualified, select strikes and calculate risk-reward
//       if (qualification.isQualified) {
//         // Select strikes
//         const strikeSelectionResult = strikeSelection.selectStrikes(
//           normalizedData,
//           qualification.tradeDirection,
//           confluence
//         );

//         if (strikeSelectionResult.success) {
//           // Calculate risk-reward
//           const trade = {
//             type: "single",
//             strikes: [
//               {
//                 strike: strikeSelectionResult.strike,
//                 type: strikeSelectionResult.type,
//               },
//             ],
//             quantity: null, // Will be determined by risk-reward engine
//             selectionReason: strikeSelectionResult.selectionReason,
//           };

//           const riskReward = await riskRewardEngine.calculateRiskReward(
//             trade,
//             normalizedData,
//             confluence,
//             regime
//           );

//           // Execute trade if risk-reward is acceptable
//           if (riskReward.isAcceptable) {
//             const executionResult = await executionEngine.executeTrade(
//               trade,
//               normalizedData,
//               confluence,
//               riskReward
//             );

//             // Emit trade event
//             if (this.io) {
//               this.io.emit("trade", {
//                 symbol,
//                 trade,
//                 riskReward,
//                 execution: executionResult,
//                 timestamp: new Date(),
//               });
//             }

//             // Log trade
//             await loggingService.logEvent("Trade Executed", {
//               symbol,
//               trade,
//               riskReward,
//               execution: executionResult,
//             });
//           } else {
//             // Log rejected trade
//             await loggingService.logEvent("Trade Rejected", {
//               symbol,
//               trade,
//               riskReward,
//               reason: "Risk-reward ratio not acceptable",
//             });
//           }
//         } else {
//           // Log strike selection failure
//           await loggingService.logEvent("Strike Selection Failed", {
//             symbol,
//             reason: strikeSelectionResult.reason,
//           });
//         }
//       }

//       // Emit analysis event
//       if (this.io) {
//         this.io.emit("analysis", {
//           symbol,
//           regime,
//           confluence,
//           qualification,
//           timestamp: new Date(),
//         });
//       }

//       console.log(`Processed ${symbol} successfully`);
//     } catch (error) {
//       console.error(`Error processing ${symbol}:`, error);
//       await loggingService.logError("Trading Engine", error, { symbol });
//     }
//   }

//   /**
//    * Get the latest option chain for a symbol
//    * @param {string} symbol - Symbol
//    * @returns {Object} Latest option chain data
//    */
//   async getLatestOptionChain(symbol) {
//     try {
//       const optionChain = await this.prisma.optionChain.findFirst({
//         where: {
//           symbol,
//         },
//         include: {
//           options: true,
//         },
//         orderBy: {
//           timestamp: "desc",
//         },
//       });

//       return optionChain;
//     } catch (error) {
//       console.error(`Error getting latest option chain for ${symbol}:`, error);
//       return null;
//     }
//   }

//   /**
//    * Get open positions
//    * @param {string} symbol - Symbol (optional)
//    * @returns {Array} Array of open positions
//    */
//   async getOpenPositions(symbol = null) {
//     return executionEngine.getOpenPositions(symbol);
//   }

//   /**
//    * Close a trade
//    * @param {string} tradeId - Trade ID
//    * @param {string} reason - Exit reason
//    * @returns {Object} Close result
//    */
//   async closeTrade(tradeId, reason) {
//     return executionEngine.closeTrade(tradeId, reason);
//   }

//   /**
//    * Cancel a trade
//    * @param {string} tradeId - Trade ID
//    * @returns {Object} Cancel result
//    */
//   async cancelTrade(tradeId) {
//     return executionEngine.cancelTrade(tradeId);
//   }

//   /**
//    * Get trading statistics
//    * @returns {Object} Trading statistics
//    */
//   async getTradingStatistics() {
//     try {
//       // Get total trades
//       const totalTrades = await this.prisma.trade.count();

//       // Get open trades
//       const openTrades = await this.prisma.trade.count({
//         where: {
//           status: "open",
//         },
//       });

//       // Get closed trades
//       const closedTrades = await this.prisma.trade.count({
//         where: {
//           status: "closed",
//         },
//       });

//       // Get profitable trades
//       const profitableTrades = await this.prisma.trade.count({
//         where: {
//           status: "closed",
//           actualReward: {
//             gt: 0,
//           },
//         },
//       });

//       // Get total P&L
//       const tradesWithPnL = await this.prisma.trade.findMany({
//         where: {
//           status: "closed",
//           actualReward: {
//             not: null,
//           },
//         },
//         select: {
//           actualReward: true,
//         },
//       });

//       const totalPnL = tradesWithPnL.reduce(
//         (sum, trade) => sum + trade.actualReward,
//         0
//       );

//       // Get win rate
//       const winRate =
//         closedTrades > 0 ? (profitableTrades / closedTrades) * 100 : 0;

//       // Get average win and loss
//       const profitableTradesData = await this.prisma.trade.findMany({
//         where: {
//           status: "closed",
//           actualReward: {
//             gt: 0,
//           },
//         },
//         select: {
//           actualReward: true,
//         },
//       });

//       const losingTradesData = await this.prisma.trade.findMany({
//         where: {
//           status: "closed",
//           actualReward: {
//             lt: 0,
//           },
//         },
//         select: {
//           actualReward: true,
//         },
//       });

//       const avgWin =
//         profitableTradesData.length > 0
//           ? profitableTradesData.reduce(
//               (sum, trade) => sum + trade.actualReward,
//               0
//             ) / profitableTradesData.length
//           : 0;

//       const avgLoss =
//         losingTradesData.length > 0
//           ? losingTradesData.reduce(
//               (sum, trade) => sum + Math.abs(trade.actualReward),
//               0
//             ) / losingTradesData.length
//           : 0;

//       // Get profit factor
//       const totalWins = profitableTradesData.reduce(
//         (sum, trade) => sum + trade.actualReward,
//         0
//       );
//       const totalLosses = losingTradesData.reduce(
//         (sum, trade) => sum + Math.abs(trade.actualReward),
//         0
//       );
//       const profitFactor = totalLosses > 0 ? totalWins / totalLosses : 0;

//       return {
//         totalTrades,
//         openTrades,
//         closedTrades,
//         profitableTrades,
//         totalPnL,
//         winRate,
//         avgWin,
//         avgLoss,
//         profitFactor,
//       };
//     } catch (error) {
//       console.error("Error getting trading statistics:", error);
//       return {
//         error: error.message,
//       };
//     }
//   }
// }


// module.exports = {
//   startTradingEngine: (io, prismaClient, redisClient) => {
//     const engine = new TradingEngine();
//     engine.start(io, prismaClient, redisClient);
//     return engine;
//   },
// };


// src/core/tradingEngine.js (updated with market time context)

/**
 * Process a market snapshot with market time context
 */
async function processSnapshot(symbol, snapshotData) {
  try {
    // Get market time context
    const marketTimeContext = require('./marketTimeContext');
    const timeContext = marketTimeContext.getCurrentTimeContext();
    
    // Check if market is open
    if (!timeContext.isMarketOpen) {
      console.log(`Skipping processing for ${symbol}: ${timeContext.message}`);
      return;
    }
    
    // Get the full snapshot from database
    const snapshot = await this.prisma.marketSnapshot.findUnique({
      where: { id: snapshotData.snapshotId },
      include: {
        options: true
      }
    });
    
    if (!snapshot) {
      console.error(`Snapshot not found: ${snapshotData.snapshotId}`);
      return;
    }
    
    // Run feature engineering with time context
    const features = featureEngineering.extractFeaturesFromSnapshot(snapshot);
    
    // Adjust features based on time context
    const timeAdjustedFeatures = this.adjustFeaturesForTime(features, timeContext);
    
    // Run regime detection
    const regimeDetection = require('./regimeDetection');
    const regime = await regimeDetection.detectRegime(symbol, snapshot);
    
    // Run theories
    const confluenceEngine = require('./confluenceEngine');
    const confluence = await confluenceEngine.analyze(snapshot, regime);
    
    // Filter signal based on time context
    const signalFilter = marketTimeContext.filterSignalForTime({
      confidence: confluence.score / 100,
      strength: confluence.score / 100
    });
    
    if (signalFilter.filtered) {
      await loggingService.logEvent('Signal filtered by time context', {
        symbol,
        reason: signalFilter.reason,
        timeContext: signalFilter.timeContext
      });
      
      return;
    }
    
    // Qualify trade
    const qualification = await tradeQualification.qualifyTrade(confluence, snapshot, regime);
    
    // ... rest of the processing with time context adjustments
  } catch (error) {
    console.error(`Error processing snapshot for ${symbol}:`, error);
    await loggingService.logError('Trading Engine', error, { symbol, snapshotData });
  }
}

/**
 * Adjust features based on time context
 * @param {Object} features - Original features
 * @param {Object} timeContext - Market time context
 * @returns {Object} Time-adjusted features
 */
function adjustFeaturesForTime(features, timeContext) {
  // Create a copy to avoid mutation
  const adjustedFeatures = { ...features };
  
  // Adjust IV based on time context
  adjustedFeatures.avgIV = features.avgIV * timeContext.riskMultiplier;
  
  // Adjust liquidity based on time context
  adjustedFeatures.avgLiquidity = features.avgLiquidity / timeContext.riskMultiplier;
  
  // Adjust volume based on time context
  adjustedFeatures.totalVolume = features.totalVolume * (2 - timeContext.riskMultiplier); // Inverse relationship
  
  return adjustedFeatures;
}