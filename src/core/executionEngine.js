// src/core/executionEngine.js
const { PrismaClient } = require("@prisma/client");
const brokerService = require("../services/brokerService");
const loggingService = require("../services/loggingService");
const { publishToRedis } = require("../config/redis");

const prisma = new PrismaClient();

/**
 * Execution Engine
 * Executes trades via broker APIs or in simulation mode
 */
class ExecutionEngine {
  constructor() {
    this.isExecuting = false;
    this.executionQueue = [];
    this.executionMode = process.env.EXECUTION_MODE || "SIMULATE"; // "SIMULATE" or "LIVE"
  }

  /**
   * Execute a trade
   * @param {Object} trade - Trade object
   * @param {Object} optionChain - Option chain data
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} riskReward - Risk-reward analysis
   * @returns {Object} Execution result
   */
  async executeTrade(trade, optionChain, confluence, riskReward) {
    try {
      // Add to execution queue
      this.executionQueue.push({
        trade,
        optionChain,
        confluence,
        riskReward,
        timestamp: new Date(),
      });

      // Process queue if not already executing
      if (!this.isExecuting) {
        this.isExecuting = true;
        await this.processExecutionQueue();
        this.isExecuting = false;
      }

      return {
        success: true,
        message: `Trade added to execution queue (${this.executionMode} mode)`,
        mode: this.executionMode,
      };
    } catch (error) {
      console.error("Error in Execution Engine:", error);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Process the execution queue
   */
  async processExecutionQueue() {
    while (this.executionQueue.length > 0) {
      const execution = this.executionQueue.shift();

      try {
        if (this.executionMode === "SIMULATE") {
          await this.executeSingleTradeSimulation(execution);
        } else {
          await this.executeSingleTradeLive(execution);
        }
      } catch (error) {
        console.error("Error executing trade:", error);
        await loggingService.logError("Execution Engine", error, { execution });
      }
    }
  }

  /**
   * Execute a single trade in simulation mode
   * @param {Object} execution - Execution object
   */
  async executeSingleTradeSimulation(execution) {
    const { trade, optionChain, confluence, riskReward } = execution;

    // Create trade record in database
    const tradeRecord = await prisma.trade.create({
      data: {
        symbol: optionChain.symbol,
        timestamp: new Date(),
        entryTime: new Date(),
        status: "open",
        type: trade.type,
        strikes: trade.strikes,
        expiry: new Date(optionChain.expiry),
        entryPrice: riskReward.positionCost,
        quantity: trade.quantity || riskReward.positionSize,
        confluenceScore: confluence.score,
        regimeAtEntry: confluence.regime || "unknown",
        theoriesAtEntry: confluence.theories || [],
        expectedRisk: riskReward.expectedRisk,
        expectedReward: riskReward.expectedReward,
        riskRewardRatio: riskReward.riskRewardRatio,
        entryReason: {
          confluence: confluence.explanation,
          riskReward: riskReward,
          selection: trade.selectionReason,
        },
      },
    });

    // Simulate order execution
    const orderResult = {
      success: true,
      orderId: `SIM_${tradeRecord.id}_${Date.now()}`,
      mode: "SIMULATION",
    };

    // Update trade record with simulated order ID
    await prisma.trade.update({
      where: { id: tradeRecord.id },
      data: {
        status: "open",
        brokerOrderId: orderResult.orderId,
      },
    });

    // Log successful execution
    await loggingService.logTrade(
      "Entry (Simulation)",
      tradeRecord,
      orderResult
    );

    // Publish to Redis
    await publishToRedis(`trade:entry:${optionChain.symbol}`, {
      tradeId: tradeRecord.id,
      symbol: optionChain.symbol,
      type: trade.type,
      strikes: trade.strikes,
      status: "open",
      timestamp: tradeRecord.entryTime,
      mode: "SIMULATION",
    });

    console.log(`Trade simulated successfully: ${tradeRecord.id}`);
  }

  /**
   * Execute a single trade in live mode
   * @param {Object} execution - Execution object
   */
  async executeSingleTradeLive(execution) {
    const { trade, optionChain, confluence, riskReward } = execution;

    // Create trade record in database
    const tradeRecord = await prisma.trade.create({
      data: {
        symbol: optionChain.symbol,
        timestamp: new Date(),
        entryTime: new Date(),
        status: "pending",
        type: trade.type,
        strikes: trade.strikes,
        expiry: new Date(optionChain.expiry),
        entryPrice: riskReward.positionCost,
        quantity: trade.quantity || riskReward.positionSize,
        confluenceScore: confluence.score,
        regimeAtEntry: confluence.regime || "unknown",
        theoriesAtEntry: confluence.theories || [],
        expectedRisk: riskReward.expectedRisk,
        expectedReward: riskReward.expectedReward,
        riskRewardRatio: riskReward.riskRewardRatio,
        entryReason: {
          confluence: confluence.explanation,
          riskReward: riskReward,
          selection: trade.selectionReason,
        },
      },
    });

    // Prepare order for broker
    const order = this.prepareOrder(trade, optionChain, tradeRecord.quantity);

    // Submit order to broker
    const orderResult = await brokerService.submitOrder(order);

    if (orderResult.success) {
      // Update trade record with broker order ID
      await prisma.trade.update({
        where: { id: tradeRecord.id },
        data: {
          status: "open",
          brokerOrderId: orderResult.orderId,
        },
      });

      // Log successful execution
      await loggingService.logTrade("Entry (Live)", tradeRecord, orderResult);

      // Publish to Redis
      await publishToRedis(`trade:entry:${optionChain.symbol}`, {
        tradeId: tradeRecord.id,
        symbol: optionChain.symbol,
        type: trade.type,
        strikes: trade.strikes,
        status: "open",
        timestamp: tradeRecord.entryTime,
        mode: "LIVE",
      });

      console.log(`Trade executed successfully: ${tradeRecord.id}`);
    } else {
      // Update trade record with error
      await prisma.trade.update({
        where: { id: tradeRecord.id },
        data: {
          status: "failed",
          exitReason: {
            type: "execution_error",
            message: orderResult.error,
          },
        },
      });

      // Log failed execution
      await loggingService.logError(
        "Execution Engine",
        new Error(orderResult.error),
        { trade: tradeRecord }
      );

      console.error(
        `Trade execution failed: ${tradeRecord.id} - ${orderResult.error}`
      );
    }
  }

  /**
   * Set execution mode
   * @param {string} mode - Execution mode ("SIMULATE" or "LIVE")
   */
  setExecutionMode(mode) {
    if (mode === "SIMULATE" || mode === "LIVE") {
      this.executionMode = mode;
      console.log(`Execution mode set to: ${mode}`);
    } else {
      console.error(
        `Invalid execution mode: ${mode}. Must be 'SIMULATE' or 'LIVE'.`
      );
    }
  }

  /**
   * Get current execution mode
   * @returns {string} Current execution mode
   */
  getExecutionMode() {
    return this.executionMode;
  }

  /**
   * Execute a trade
   * @param {Object} trade - Trade object
   * @param {Object} optionChain - Option chain data
   * @param {Object} confluence - Confluence analysis result
   * @param {Object} riskReward - Risk-reward analysis
   * @returns {Object} Execution result
   */
  async executeTrade(trade, optionChain, confluence, riskReward) {
    try {
      // Add to execution queue
      this.executionQueue.push({
        trade,
        optionChain,
        confluence,
        riskReward,
        timestamp: new Date(),
      });

      // Process queue if not already executing
      if (!this.isExecuting) {
        this.isExecuting = true;
        await this.processExecutionQueue();
        this.isExecuting = false;
      }

      return {
        success: true,
        message: "Trade added to execution queue",
      };
    } catch (error) {
      console.error("Error in Execution Engine:", error);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Process the execution queue
   */
  async processExecutionQueue() {
    while (this.executionQueue.length > 0) {
      const execution = this.executionQueue.shift();

      try {
        await this.executeSingleTrade(execution);
      } catch (error) {
        console.error("Error executing trade:", error);
        await loggingService.logError("Execution Engine", error, { execution });
      }
    }
  }

  /**
   * Execute a single trade
   * @param {Object} execution - Execution object
   */
  async executeSingleTrade(execution) {
    const { trade, optionChain, confluence, riskReward } = execution;

    // Create trade record in database
    const tradeRecord = await prisma.trade.create({
      data: {
        symbol: optionChain.symbol,
        timestamp: new Date(),
        entryTime: new Date(),
        status: "pending",
        type: trade.type,
        strikes: trade.strikes,
        expiry: new Date(optionChain.expiry),
        entryPrice: riskReward.positionCost,
        quantity: trade.quantity || riskReward.positionSize,
        confluenceScore: confluence.score,
        regimeAtEntry: confluence.regime || "unknown",
        theoriesAtEntry: confluence.theories || [],
        expectedRisk: riskReward.expectedRisk,
        expectedReward: riskReward.expectedReward,
        riskRewardRatio: riskReward.riskRewardRatio,
        entryReason: {
          confluence: confluence.explanation,
          riskReward: riskReward,
          selection: trade.selectionReason,
        },
      },
    });

    // Prepare order for broker
    const order = this.prepareOrder(trade, optionChain, tradeRecord.quantity);

    // Submit order to broker
    const orderResult = await brokerService.submitOrder(order);

    if (orderResult.success) {
      // Update trade record with broker order ID
      await prisma.trade.update({
        where: { id: tradeRecord.id },
        data: {
          status: "open",
          brokerOrderId: orderResult.orderId,
        },
      });

      // Log successful execution
      await loggingService.logTrade("Entry", tradeRecord, orderResult);

      // Publish to Redis
      await publishToRedis(`trade:entry:${optionChain.symbol}`, {
        tradeId: tradeRecord.id,
        symbol: optionChain.symbol,
        type: trade.type,
        strikes: trade.strikes,
        status: "open",
        timestamp: tradeRecord.entryTime,
      });

      console.log(`Trade executed successfully: ${tradeRecord.id}`);
    } else {
      // Update trade record with error
      await prisma.trade.update({
        where: { id: tradeRecord.id },
        data: {
          status: "failed",
          exitReason: {
            type: "execution_error",
            message: orderResult.error,
          },
        },
      });

      // Log failed execution
      await loggingService.logError(
        "Execution Engine",
        new Error(orderResult.error),
        { trade: tradeRecord }
      );

      console.error(
        `Trade execution failed: ${tradeRecord.id} - ${orderResult.error}`
      );
    }
  }

  /**
   * Prepare order for broker
   * @param {Object} trade - Trade object
   * @param {Object} optionChain - Option chain data
   * @param {number} quantity - Quantity
   * @returns {Object} Order object
   */
  prepareOrder(trade, optionChain, quantity) {
    const { strikes, type } = trade;
    const { options, symbol } = optionChain;

    let order = {
      symbol,
      quantity,
      orderType: "market", // Default to market order
      duration: "day", // Default to day order
    };

    if (type === "single") {
      // Single option
      const strike = strikes[0];
      const option = options.find(
        (opt) => opt.strike === strike.strike && opt.type === strike.type
      );

      if (option) {
        order.optionSymbol = this.getOptionSymbol(
          symbol,
          option.strike,
          option.expiry,
          option.type
        );
        order.action = "buy"; // Default to buy for single options
      }
    } else if (type === "spread") {
      // Spread
      order.orderType = "spread";
      order.spreadType = trade.spreadType;
      order.legs = [];

      for (const strike of strikes) {
        const option = options.find(
          (opt) => opt.strike === strike.strike && opt.type === strike.type
        );

        if (option) {
          order.legs.push({
            optionSymbol: this.getOptionSymbol(
              symbol,
              option.strike,
              option.expiry,
              option.type
            ),
            action: strike.action,
            quantity,
          });
        }
      }
    }

    return order;
  }

  /**
   * Get option symbol for broker
   * @param {string} symbol - Underlying symbol
   * @param {number} strike - Strike price
   * @param {Date} expiry - Expiry date
   * @param {string} type - Option type ('call' or 'put')
   * @returns {string} Option symbol
   */
  getOptionSymbol(symbol, strike, expiry, type) {
    // Format expiry as YYMMDD
    const expiryDate = new Date(expiry);
    const yy = expiryDate.getFullYear() % 100;
    const mm = (expiryDate.getMonth() + 1).toString().padStart(2, "0");
    const dd = expiryDate.getDate().toString().padStart(2, "0");
    const expiryStr = `${yy}${mm}${dd}`;

    // Format strike without decimal
    const strikeStr = strike.toString().replace(".", "");

    // Option type code
    const typeCode = type === "call" ? "C" : "P";

    // Combine parts
    return `${symbol}${expiryStr}${typeCode}${strikeStr}000`;
  }

  /**
   * Close a trade
   * @param {string} tradeId - Trade ID
   * @param {string} reason - Exit reason
   * @returns {Object} Close result
   */
  async closeTrade(tradeId, reason) {
    try {
      // Get trade record
      const trade = await prisma.trade.findUnique({
        where: { id: tradeId },
      });

      if (!trade) {
        return {
          success: false,
          error: "Trade not found",
        };
      }

      if (trade.status !== "open") {
        return {
          success: false,
          error: "Trade is not open",
        };
      }

      // Prepare close order
      const closeOrder = this.prepareCloseOrder(trade);

      // Submit close order to broker
      const orderResult = await brokerService.submitOrder(closeOrder);

      if (orderResult.success) {
        // Calculate exit price
        const exitPrice = await this.calculateExitPrice(trade);

        // Calculate actual risk and reward
        const actualRisk = Math.abs(trade.entryPrice - exitPrice);
        const actualReward =
          trade.type === "credit"
            ? trade.entryPrice - exitPrice
            : exitPrice - trade.entryPrice;

        // Update trade record
        await prisma.trade.update({
          where: { id: tradeId },
          data: {
            status: "closed",
            exitTime: new Date(),
            exitPrice,
            actualRisk,
            actualReward,
            brokerExitOrderId: orderResult.orderId,
            exitReason: {
              type: reason.type || "manual",
              message: reason.message || "Manual close",
              timestamp: new Date(),
            },
          },
        });

        // Log successful exit
        await loggingService.logTrade("Exit", trade, orderResult);

        // Publish to Redis
        await publishToRedis(`trade:exit:${trade.symbol}`, {
          tradeId,
          symbol: trade.symbol,
          status: "closed",
          timestamp: new Date(),
          exitReason: reason,
        });

        console.log(`Trade closed successfully: ${tradeId}`);

        return {
          success: true,
          message: "Trade closed successfully",
        };
      } else {
        // Log failed exit
        await loggingService.logError(
          "Execution Engine",
          new Error(orderResult.error),
          { trade }
        );

        return {
          success: false,
          error: orderResult.error,
        };
      }
    } catch (error) {
      console.error("Error closing trade:", error);
      await loggingService.logError("Execution Engine", error, { tradeId });

      return {
        success: false,
        error: error.message,
      };
    }
  }

  /**
   * Prepare close order for broker
   * @param {Object} trade - Trade object
   * @returns {Object} Close order object
   */
  prepareCloseOrder(trade) {
    const { symbol, type, strikes, quantity, brokerOrderId } = trade;

    let closeOrder = {
      symbol,
      quantity,
      orderType: "market",
      duration: "day",
      parentOrderId: brokerOrderId, // Reference to original order
    };

    if (type === "single") {
      // Single option - close with opposite action
      const strike = strikes[0];
      closeOrder.optionSymbol = this.getOptionSymbol(
        symbol,
        strike.strike,
        trade.expiry,
        strike.type
      );
      closeOrder.action = "sell"; // Close with sell
    } else if (type === "spread") {
      // Spread - close with opposite actions
      closeOrder.orderType = "spread";
      closeOrder.spreadType = trade.spreadType;
      closeOrder.legs = [];

      for (const strike of strikes) {
        closeOrder.legs.push({
          optionSymbol: this.getOptionSymbol(
            symbol,
            strike.strike,
            trade.expiry,
            strike.type
          ),
          action: strike.action === "buy" ? "sell" : "buy", // Opposite action
          quantity,
        });
      }
    }

    return closeOrder;
  }

  /**
   * Calculate exit price
   * @param {Object} trade - Trade object
   * @returns {number} Exit price
   */
  async calculateExitPrice(trade) {
    // This is a simplified implementation
    // In practice, you would get the actual fill price from the broker

    // For now, we'll use the mid price of the options at exit
    // This would be updated with the actual fill price from the broker

    // For single options
    if (trade.type === "single") {
      const strike = trade.strikes[0];
      // This would be replaced with actual market data at exit
      return trade.entryPrice * 0.5; // Example: 50% of entry price
    }

    // For spreads
    if (trade.type === "spread") {
      // This would be replaced with actual market data at exit
      return trade.entryPrice * 0.2; // Example: 20% of entry price
    }

    return trade.entryPrice;
  }

  /**
   * Get open positions
   * @param {string} symbol - Symbol (optional)
   * @returns {Array} Array of open positions
   */
  async getOpenPositions(symbol = null) {
    try {
      const whereClause = {
        status: "open",
      };

      if (symbol) {
        whereClause.symbol = symbol;
      }

      const openPositions = await prisma.trade.findMany({
        where: whereClause,
        orderBy: {
          entryTime: "desc",
        },
      });

      return openPositions;
    } catch (error) {
      console.error("Error getting open positions:", error);
      return [];
    }
  }

  /**
   * Cancel a trade
   * @param {string} tradeId - Trade ID
   * @returns {Object} Cancel result
   */
  async cancelTrade(tradeId) {
    try {
      // Get trade record
      const trade = await prisma.trade.findUnique({
        where: { id: tradeId },
      });

      if (!trade) {
        return {
          success: false,
          error: "Trade not found",
        };
      }

      if (trade.status !== "pending") {
        return {
          success: false,
          error: "Trade is not pending",
        };
      }

      // Cancel order with broker
      const cancelResult = await brokerService.cancelOrder(trade.brokerOrderId);

      if (cancelResult.success) {
        // Update trade record
        await prisma.trade.update({
          where: { id: tradeId },
          data: {
            status: "cancelled",
            exitTime: new Date(),
            exitReason: {
              type: "cancelled",
              message: "Trade cancelled",
              timestamp: new Date(),
            },
          },
        });

        // Log successful cancellation
        await loggingService.logTrade("Cancel", trade, cancelResult);

        console.log(`Trade cancelled successfully: ${tradeId}`);

        return {
          success: true,
          message: "Trade cancelled successfully",
        };
      } else {
        // Log failed cancellation
        await loggingService.logError(
          "Execution Engine",
          new Error(cancelResult.error),
          { trade }
        );

        return {
          success: false,
          error: cancelResult.error,
        };
      }
    } catch (error) {
      console.error("Error cancelling trade:", error);
      await loggingService.logError("Execution Engine", error, { tradeId });

      return {
        success: false,
        error: error.message,
      };
    }
  }
}

module.exports = new ExecutionEngine();
