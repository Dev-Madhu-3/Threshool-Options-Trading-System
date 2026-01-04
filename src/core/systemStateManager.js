// src/core/systemStateManager.js
const { PrismaClient } = require('@prisma/client');
const { publishToRedis } = require('../config/redis');
const loggingService = require('../services/loggingService');

const prisma = new PrismaClient();

/**
 * System State Manager
 * Single source of truth for system-wide state and risk controls
 */
class SystemStateManager {
  constructor() {
    this.state = {
      tradingEnabled: true,
      globalRiskMode: 'NORMAL', // NORMAL, DEFENSIVE, EMERGENCY_STOP
      maxConcurrentTrades: 5,
      maxDailyLoss: 1000, // In currency units
      maxConsecutiveLosses: 3,
      currentConcurrentTrades: 0,
      dailyLosses: 0,
      consecutiveLosses: 0,
      lastResetDate: new Date().toDateString(),
      emergencyStopReason: null,
      cooldownUntil: null
    };
    
    // Initialize state from database
    this.initializeState();
  }
  
  /**
   * Initialize state from database
   */
  async initializeState() {
    try {
      const savedState = await prisma.systemState.findFirst({
        orderBy: { timestamp: 'desc' }
      });
      
      if (savedState) {
        this.state = { ...this.state, ...savedState.state };
        
        // Check if we need to reset daily counters
        const today = new Date().toDateString();
        if (this.state.lastResetDate !== today) {
          this.resetDailyCounters();
        }
        
        // Check if cooldown has expired
        if (this.state.cooldownUntil && new Date() > new Date(this.state.cooldownUntil)) {
          this.state.cooldownUntil = null;
          this.state.globalRiskMode = 'NORMAL';
        }
      }
      
      // Save initial state
      await this.saveState();
      
      console.log('System State Manager initialized');
    } catch (error) {
      console.error('Error initializing System State Manager:', error);
    }
  }
  
  /**
   * Check if trading is enabled
   * @returns {boolean} True if trading is enabled
   */
  isTradingEnabled() {
    return this.state.tradingEnabled && this.state.globalRiskMode !== 'EMERGENCY_STOP';
  }
  
  /**
   * Check if a new trade can be opened
   * @param {string} symbol - Symbol to trade
   * @returns {Object} Result with allowed flag and reason
   */
  canOpenNewTrade(symbol) {
    // Check if trading is enabled
    if (!this.isTradingEnabled()) {
      return {
        allowed: false,
        reason: this.state.globalRiskMode === 'EMERGENCY_STOP' 
          ? `Emergency stop: ${this.state.emergencyStopReason}` 
          : 'Trading is disabled'
      };
    }
    
    // Check if in cooldown
    if (this.state.cooldownUntil && new Date() < new Date(this.state.cooldownUntil)) {
      return {
        allowed: false,
        reason: `System in cooldown until ${this.state.cooldownUntil}`
      };
    }
    
    // Check concurrent trades limit
    if (this.state.currentConcurrentTrades >= this.state.maxConcurrentTrades) {
      return {
        allowed: false,
        reason: `Maximum concurrent trades reached: ${this.state.currentConcurrentTrades}/${this.state.maxConcurrentTrades}`
      };
    }
    
    // Check daily loss limit
    if (this.state.dailyLosses >= this.state.maxDailyLoss) {
      return {
        allowed: false,
        reason: `Daily loss limit reached: ${this.state.dailyLosses}/${this.state.maxDailyLoss}`
      };
    }
    
    // Check consecutive losses
    if (this.state.consecutiveLosses >= this.state.maxConsecutiveLosses) {
      return {
        allowed: false,
        reason: `Maximum consecutive losses reached: ${this.state.consecutiveLosses}/${this.state.maxConsecutiveLosses}`
      };
    }
    
    return { allowed: true };
  }
  
  /**
   * Register a new trade
   * @param {string} tradeId - Trade ID
   * @param {string} symbol - Symbol
   */
  async registerTrade(tradeId, symbol) {
    this.state.currentConcurrentTrades++;
    await this.saveState();
    
    console.log(`Trade registered: ${tradeId} (${symbol}). Current concurrent trades: ${this.state.currentConcurrentTrades}`);
  }
  
  /**
   * Unregister a trade
   * @param {string} tradeId - Trade ID
   * @param {number} pnl - Trade P&L
   */
  async unregisterTrade(tradeId, pnl) {
    this.state.currentConcurrentTrades = Math.max(0, this.state.currentConcurrentTrades - 1);
    
    // Update loss tracking
    if (pnl < 0) {
      this.state.dailyLosses += Math.abs(pnl);
      this.state.consecutiveLosses++;
      
      // Check if we need to enter defensive mode
      if (this.state.consecutiveLosses >= this.state.maxConsecutiveLosses) {
        this.enterDefensiveMode(`Consecutive losses threshold reached: ${this.state.consecutiveLosses}`);
      }
      
      // Check if we need to stop trading
      if (this.state.dailyLosses >= this.state.maxDailyLoss) {
        this.emergencyStop(`Daily loss limit reached: ${this.state.dailyLosses}`);
      }
    } else {
      // Reset consecutive losses on profitable trade
      this.state.consecutiveLosses = 0;
    }
    
    await this.saveState();
    
    console.log(`Trade unregistered: ${tradeId}. P&L: ${pnl}. Current consecutive losses: ${this.state.consecutiveLosses}`);
  }
  
  /**
   * Enter defensive mode
   * @param {string} reason - Reason for entering defensive mode
   */
  async enterDefensiveMode(reason) {
    this.state.globalRiskMode = 'DEFENSIVE';
    this.state.maxConcurrentTrades = Math.max(1, Math.floor(this.state.maxConcurrentTrades / 2));
    
    await this.saveState();
    await loggingService.logEvent('System entered defensive mode', { reason });
    await publishToRedis('system:state', { mode: 'DEFENSIVE', reason });
    
    console.log(`System entered DEFENSIVE mode: ${reason}`);
  }
  
  /**
   * Emergency stop
   * @param {string} reason - Reason for emergency stop
   */
  async emergencyStop(reason) {
    this.state.globalRiskMode = 'EMERGENCY_STOP';
    this.state.tradingEnabled = false;
    this.state.emergencyStopReason = reason;
    
    // Set cooldown for 24 hours
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    this.state.cooldownUntil = tomorrow.toISOString();
    
    await this.saveState();
    await loggingService.logEvent('System emergency stop', { reason });
    await publishToRedis('system:state', { mode: 'EMERGENCY_STOP', reason, cooldownUntil: this.state.cooldownUntil });
    
    console.log(`EMERGENCY STOP activated: ${reason}`);
  }
  
  /**
   * Reset daily counters
   */
  async resetDailyCounters() {
    this.state.dailyLosses = 0;
    this.state.lastResetDate = new Date().toDateString();
    
    // Reset to normal mode if in defensive mode
    if (this.state.globalRiskMode === 'DEFENSIVE') {
      this.state.globalRiskMode = 'NORMAL';
      this.state.maxConcurrentTrades = 5; // Reset to default
    }
    
    await this.saveState();
    await loggingService.logEvent('Daily counters reset');
    
    console.log('Daily counters reset');
  }
  
  /**
   * Enable trading
   */
  async enableTrading() {
    this.state.tradingEnabled = true;
    
    await this.saveState();
    await loggingService.logEvent('Trading enabled');
    await publishToRedis('system:state', { tradingEnabled: true });
    
    console.log('Trading enabled');
  }
  
  /**
   * Disable trading
   * @param {string} reason - Reason for disabling trading
   */
  async disableTrading(reason) {
    this.state.tradingEnabled = false;
    
    await this.saveState();
    await loggingService.logEvent('Trading disabled', { reason });
    await publishToRedis('system:state', { tradingEnabled: false, reason });
    
    console.log(`Trading disabled: ${reason}`);
  }
  
  /**
   * Get current state
   * @returns {Object} Current system state
   */
  getState() {
    return { ...this.state };
  }
  
  /**
   * Save state to database
   */
  async saveState() {
    try {
      await prisma.systemState.create({
        data: {
          state: this.state,
          timestamp: new Date()
        }
      });
    } catch (error) {
      console.error('Error saving system state:', error);
    }
  }
}

// Singleton instance
const systemStateManager = new SystemStateManager();

module.exports = systemStateManager;