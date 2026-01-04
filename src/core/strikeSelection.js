// src/core/strikeSelection.js
const {
  calculateDaysToExpiry,
  calculateProbability,
} = require("../utils/calculations");

/**
 * Strike Selection Module
 * Selects optimal strikes for trading based on various criteria
 */
class StrikeSelection {
  constructor() {
    this.deltaTarget = 0.3; // Target delta for strike selection
    this.maxStrikeDistance = 0.1; // Maximum strike distance as percentage of spot price
  }

  /**
   * Select optimal strikes for trading
   * @param {Object} optionChain - Option chain data
   * @param {string} direction - Trade direction ('bullish', 'bearish', or 'neutral')
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes with reasoning
   */
  selectStrikes(optionChain, direction, confluence) {
    try {
      const { options, spotPrice } = optionChain;

      // Filter options by type based on direction
      let relevantOptions;
      if (direction === "bullish") {
        relevantOptions = options.filter((opt) => opt.type === "call");
      } else if (direction === "bearish") {
        relevantOptions = options.filter((opt) => opt.type === "put");
      } else {
        // For neutral direction, consider both calls and puts
        relevantOptions = options;
      }

      // Filter out illiquid options
      const liquidOptions = relevantOptions.filter((opt) => opt.liquidity > 50);

      if (liquidOptions.length === 0) {
        return {
          success: false,
          reason: "No liquid options available for strike selection",
        };
      }

      // Select strike based on strategy
      let selectedStrike;
      let selectionReason;

      if (direction === "bullish") {
        // For bullish trades, select OTM call with delta close to target
        const otmCalls = liquidOptions.filter((opt) => opt.strike > spotPrice);
        selectedStrike = this.selectStrikeByDelta(otmCalls, this.deltaTarget);
        selectionReason = `Selected OTM call with delta closest to ${this.deltaTarget}`;
      } else if (direction === "bearish") {
        // For bearish trades, select OTM put with delta close to target
        const otmPuts = liquidOptions.filter((opt) => opt.strike < spotPrice);
        selectedStrike = this.selectStrikeByDelta(otmPuts, -this.deltaTarget);
        selectionReason = `Selected OTM put with delta closest to -${this.deltaTarget}`;
      } else {
        // For neutral trades, select ATM strike
        selectedStrike = this.selectATMStrike(liquidOptions, spotPrice);
        selectionReason = "Selected ATM strike for neutral strategy";
      }

      if (!selectedStrike) {
        return {
          success: false,
          reason: "Could not find suitable strike",
        };
      }

      // Validate strike distance
      const strikeDistance =
        Math.abs(selectedStrike.strike - spotPrice) / spotPrice;
      if (strikeDistance > this.maxStrikeDistance) {
        return {
          success: false,
          reason: `Selected strike too far from spot price: ${strikeDistance.toFixed(
            2
          )} > ${this.maxStrikeDistance}`,
        };
      }

      // Calculate additional metrics
      const daysToExpiry = calculateDaysToExpiry(optionChain.expiry);
      const probability = calculateProbability(
        selectedStrike.delta,
        selectedStrike.type
      );

      return {
        success: true,
        strike: selectedStrike.strike,
        type: selectedStrike.type,
        selectionReason,
        metrics: {
          delta: selectedStrike.delta,
          gamma: selectedStrike.gamma,
          theta: selectedStrike.theta,
          vega: selectedStrike.vega,
          impliedVol: selectedStrike.impliedVol,
          midPrice: (selectedStrike.bid + selectedStrike.ask) / 2,
          liquidity: selectedStrike.liquidity,
          strikeDistance,
          daysToExpiry,
          probability,
        },
        confluence,
      };
    } catch (error) {
      console.error("Error in Strike Selection:", error);
      return {
        success: false,
        reason: `Error in strike selection: ${error.message}`,
      };
    }
  }

  /**
   * Select strike by delta
   * @param {Array} options - Array of option data
   * @param {number} targetDelta - Target delta
   * @returns {Object} Selected option
   */
  selectStrikeByDelta(options, targetDelta) {
    if (!options || options.length === 0) {
      return null;
    }

    // Find option with delta closest to target
    let closestOption = null;
    let minDistance = Infinity;

    for (const option of options) {
      const distance = Math.abs(option.delta - targetDelta);
      if (distance < minDistance) {
        minDistance = distance;
        closestOption = option;
      }
    }

    return closestOption;
  }

  /**
   * Select ATM strike
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @returns {Object} Selected option
   */
  selectATMStrike(options, spotPrice) {
    if (!options || options.length === 0) {
      return null;
    }

    // Find option with strike closest to spot price
    let closestOption = null;
    let minDistance = Infinity;

    for (const option of options) {
      const distance = Math.abs(option.strike - spotPrice);
      if (distance < minDistance) {
        minDistance = distance;
        closestOption = option;
      }
    }

    return closestOption;
  }

  /**
   * Select strikes for spread strategies
   * @param {Object} optionChain - Option chain data
   * @param {string} spreadType - Type of spread ('credit', 'debit', 'ironCondor', etc.)
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for spread
   */
  selectSpreadStrikes(optionChain, spreadType, confluence) {
    try {
      const { options, spotPrice } = optionChain;

      switch (spreadType) {
        case "creditCall":
          return this.selectCreditCallSpread(options, spotPrice, confluence);
        case "creditPut":
          return this.selectCreditPutSpread(options, spotPrice, confluence);
        case "debitCall":
          return this.selectDebitCallSpread(options, spotPrice, confluence);
        case "debitPut":
          return this.selectDebitPutSpread(options, spotPrice, confluence);
        case "ironCondor":
          return this.selectIronCondor(options, spotPrice, confluence);
        default:
          return {
            success: false,
            reason: `Unknown spread type: ${spreadType}`,
          };
      }
    } catch (error) {
      console.error("Error in Spread Strike Selection:", error);
      return {
        success: false,
        reason: `Error in spread strike selection: ${error.message}`,
      };
    }
  }

  /**
   * Select strikes for credit call spread
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for credit call spread
   */
  selectCreditCallSpread(options, spotPrice, confluence) {
    // Filter for call options
    const calls = options.filter((opt) => opt.type === "call");

    // Filter out illiquid options
    const liquidCalls = calls.filter((opt) => opt.liquidity > 50);

    if (liquidCalls.length < 2) {
      return {
        success: false,
        reason: "Not enough liquid call options for credit spread",
      };
    }

    // Find OTM calls
    const otmCalls = liquidCalls.filter((opt) => opt.strike > spotPrice);

    if (otmCalls.length < 2) {
      return {
        success: false,
        reason: "Not enough OTM call options for credit spread",
      };
    }

    // Sort by strike
    otmCalls.sort((a, b) => a.strike - b.strike);

    // Select short strike (lower strike) and long strike (higher strike)
    // Short strike should have delta around -0.2 to -0.3
    const shortStrike = this.selectStrikeByDelta(otmCalls, -0.25);

    if (!shortStrike) {
      return {
        success: false,
        reason: "Could not find suitable short strike for credit call spread",
      };
    }

    // Find long strike (one or two strikes above short strike)
    const higherStrikes = otmCalls.filter(
      (opt) => opt.strike > shortStrike.strike
    );

    if (higherStrikes.length === 0) {
      return {
        success: false,
        reason: "Could not find suitable long strike for credit call spread",
      };
    }

    // Select the next higher strike
    const longStrike = higherStrikes[0];

    // Calculate spread metrics
    const shortPrice = (shortStrike.bid + shortStrike.ask) / 2;
    const longPrice = (longStrike.bid + longStrike.ask) / 2;
    const credit = shortPrice - longPrice;
    const maxRisk = longStrike.strike - shortStrike.strike - credit;
    const maxReward = credit;
    const breakeven = shortStrike.strike + credit;

    return {
      success: true,
      spreadType: "creditCall",
      shortStrike: {
        strike: shortStrike.strike,
        price: shortPrice,
        delta: shortStrike.delta,
      },
      longStrike: {
        strike: longStrike.strike,
        price: longPrice,
        delta: longStrike.delta,
      },
      metrics: {
        credit,
        maxRisk,
        maxReward,
        riskRewardRatio: maxReward / maxRisk,
        breakeven,
        probability: calculateProbability(shortStrike.delta, "call"),
      },
    };
  }

  /**
   * Select strikes for credit put spread
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for credit put spread
   */
  selectCreditPutSpread(options, spotPrice, confluence) {
    // Filter for put options
    const puts = options.filter((opt) => opt.type === "put");

    // Filter out illiquid options
    const liquidPuts = puts.filter((opt) => opt.liquidity > 50);

    if (liquidPuts.length < 2) {
      return {
        success: false,
        reason: "Not enough liquid put options for credit spread",
      };
    }

    // Find OTM puts
    const otmPuts = liquidPuts.filter((opt) => opt.strike < spotPrice);

    if (otmPuts.length < 2) {
      return {
        success: false,
        reason: "Not enough OTM put options for credit spread",
      };
    }

    // Sort by strike (descending)
    otmPuts.sort((a, b) => b.strike - a.strike);

    // Select short strike (higher strike) and long strike (lower strike)
    // Short strike should have delta around 0.2 to 0.3
    const shortStrike = this.selectStrikeByDelta(otmPuts, 0.25);

    if (!shortStrike) {
      return {
        success: false,
        reason: "Could not find suitable short strike for credit put spread",
      };
    }

    // Find long strike (one or two strikes below short strike)
    const lowerStrikes = otmPuts.filter(
      (opt) => opt.strike < shortStrike.strike
    );

    if (lowerStrikes.length === 0) {
      return {
        success: false,
        reason: "Could not find suitable long strike for credit put spread",
      };
    }

    // Select the next lower strike
    const longStrike = lowerStrikes[0];

    // Calculate spread metrics
    const shortPrice = (shortStrike.bid + shortStrike.ask) / 2;
    const longPrice = (longStrike.bid + longStrike.ask) / 2;
    const credit = shortPrice - longPrice;
    const maxRisk = shortStrike.strike - longStrike.strike - credit;
    const maxReward = credit;
    const breakeven = shortStrike.strike - credit;

    return {
      success: true,
      spreadType: "creditPut",
      shortStrike: {
        strike: shortStrike.strike,
        price: shortPrice,
        delta: shortStrike.delta,
      },
      longStrike: {
        strike: longStrike.strike,
        price: longPrice,
        delta: longStrike.delta,
      },
      metrics: {
        credit,
        maxRisk,
        maxReward,
        riskRewardRatio: maxReward / maxRisk,
        breakeven,
        probability: calculateProbability(shortStrike.delta, "put"),
      },
    };
  }

  /**
   * Select strikes for debit call spread
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for debit call spread
   */
  selectDebitCallSpread(options, spotPrice, confluence) {
    // Filter for call options
    const calls = options.filter((opt) => opt.type === "call");

    // Filter out illiquid options
    const liquidCalls = calls.filter((opt) => opt.liquidity > 50);

    if (liquidCalls.length < 2) {
      return {
        success: false,
        reason: "Not enough liquid call options for debit spread",
      };
    }

    // Find ATM and OTM calls
    const atmCalls = liquidCalls.filter(
      (opt) => Math.abs(opt.strike - spotPrice) < spotPrice * 0.05
    );
    const otmCalls = liquidCalls.filter((opt) => opt.strike > spotPrice);

    if (atmCalls.length === 0 || otmCalls.length === 0) {
      return {
        success: false,
        reason: "Not enough suitable call options for debit spread",
      };
    }

    // Select long strike (ATM or slightly ITM)
    const longStrike = atmCalls[0];

    // Select short strike (OTM, one or two strikes above long strike)
    const higherStrikes = otmCalls.filter(
      (opt) => opt.strike > longStrike.strike
    );

    if (higherStrikes.length === 0) {
      return {
        success: false,
        reason: "Could not find suitable short strike for debit call spread",
      };
    }

    // Select the next higher strike
    const shortStrike = higherStrikes[0];

    // Calculate spread metrics
    const longPrice = (longStrike.bid + longStrike.ask) / 2;
    const shortPrice = (shortStrike.bid + shortStrike.ask) / 2;
    const debit = longPrice - shortPrice;
    const maxRisk = debit;
    const maxReward = shortStrike.strike - longStrike.strike - debit;
    const breakeven = longStrike.strike + debit;

    return {
      success: true,
      spreadType: "debitCall",
      longStrike: {
        strike: longStrike.strike,
        price: longPrice,
        delta: longStrike.delta,
      },
      shortStrike: {
        strike: shortStrike.strike,
        price: shortPrice,
        delta: shortStrike.delta,
      },
      metrics: {
        debit,
        maxRisk,
        maxReward,
        riskRewardRatio: maxReward / maxRisk,
        breakeven,
        probability: calculateProbability(longStrike.delta, "call"),
      },
    };
  }

  /**
   * Select strikes for debit put spread
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for debit put spread
   */
  selectDebitPutSpread(options, spotPrice, confluence) {
    // Filter for put options
    const puts = options.filter((opt) => opt.type === "put");

    // Filter out illiquid options
    const liquidPuts = puts.filter((opt) => opt.liquidity > 50);

    if (liquidPuts.length < 2) {
      return {
        success: false,
        reason: "Not enough liquid put options for debit spread",
      };
    }

    // Find ATM and OTM puts
    const atmPuts = liquidPuts.filter(
      (opt) => Math.abs(opt.strike - spotPrice) < spotPrice * 0.05
    );
    const otmPuts = liquidPuts.filter((opt) => opt.strike < spotPrice);

    if (atmPuts.length === 0 || otmPuts.length === 0) {
      return {
        success: false,
        reason: "Not enough suitable put options for debit spread",
      };
    }

    // Select long strike (ATM or slightly ITM)
    const longStrike = atmPuts[0];

    // Select short strike (OTM, one or two strikes below long strike)
    const lowerStrikes = otmPuts.filter(
      (opt) => opt.strike < longStrike.strike
    );

    if (lowerStrikes.length === 0) {
      return {
        success: false,
        reason: "Could not find suitable short strike for debit put spread",
      };
    }

    // Select the next lower strike
    const shortStrike = lowerStrikes[0];

    // Calculate spread metrics
    const longPrice = (longStrike.bid + longStrike.ask) / 2;
    const shortPrice = (shortStrike.bid + shortStrike.ask) / 2;
    const debit = longPrice - shortPrice;
    const maxRisk = debit;
    const maxReward = longStrike.strike - shortStrike.strike - debit;
    const breakeven = longStrike.strike - debit;

    return {
      success: true,
      spreadType: "debitPut",
      longStrike: {
        strike: longStrike.strike,
        price: longPrice,
        delta: longStrike.delta,
      },
      shortStrike: {
        strike: shortStrike.strike,
        price: shortPrice,
        delta: shortStrike.delta,
      },
      metrics: {
        debit,
        maxRisk,
        maxReward,
        riskRewardRatio: maxReward / maxRisk,
        breakeven,
        probability: calculateProbability(longStrike.delta, "put"),
      },
    };
  }

  /**
   * Select strikes for iron condor
   * @param {Array} options - Array of option data
   * @param {number} spotPrice - Spot price
   * @param {Object} confluence - Confluence analysis result
   * @returns {Object} Selected strikes for iron condor
   */
  selectIronCondor(options, spotPrice, confluence) {
    // Get credit call spread
    const callSpread = this.selectCreditCallSpread(
      options,
      spotPrice,
      confluence
    );

    // Get credit put spread
    const putSpread = this.selectCreditPutSpread(
      options,
      spotPrice,
      confluence
    );

    if (!callSpread.success || !putSpread.success) {
      return {
        success: false,
        reason: "Could not form iron condor from credit spreads",
      };
    }

    // Calculate iron condor metrics
    const totalCredit = callSpread.metrics.credit + putSpread.metrics.credit;
    const maxRisk = Math.min(
      callSpread.metrics.maxRisk,
      putSpread.metrics.maxRisk
    );
    const maxReward = totalCredit;
    const riskRewardRatio = maxReward / maxRisk;
    const upperBreakeven = callSpread.metrics.breakeven;
    const lowerBreakeven = putSpread.metrics.breakeven;

    return {
      success: true,
      spreadType: "ironCondor",
      callSpread,
      putSpread,
      metrics: {
        totalCredit,
        maxRisk,
        maxReward,
        riskRewardRatio,
        upperBreakeven,
        lowerBreakeven,
        profitRange: upperBreakeven - lowerBreakeven,
      },
    };
  }
}

module.exports = new StrikeSelection();
