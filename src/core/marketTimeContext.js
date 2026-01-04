// src/core/marketTimeContext.js

/**
 * Market Time Context
 * Provides time-aware risk adjustments for Indian markets
 */
class MarketTimeContext {
  constructor() {
    // Indian market hours
    this.marketHours = {
      open: "09:15",
      close: "15:30",
      lunchStart: "12:30",
      lunchEnd: "13:30",
    };

    // Time periods
    this.timePeriods = {
      PRE_MARKET: {
        start: "09:00",
        end: "09:15",
        riskMultiplier: 2.0,
        label: "PRE_MARKET",
      },
      OPENING: {
        start: "09:15",
        end: "09:30",
        riskMultiplier: 1.3,
        label: "OPENING",
      },
      MORNING: {
        start: "09:30",
        end: "12:30",
        riskMultiplier: 1.0,
        label: "MORNING",
      },
      LUNCH: {
        start: "12:30",
        end: "13:30",
        riskMultiplier: 0.8,
        label: "LUNCH",
      },
      AFTERNOON: {
        start: "13:30",
        end: "15:00",
        riskMultiplier: 1.1,
        label: "AFTERNOON",
      },
      CLOSING: {
        start: "15:00",
        end: "15:30",
        riskMultiplier: 1.4,
        label: "CLOSING",
      },
      POST_MARKET: {
        start: "15:30",
        end: "16:00",
        riskMultiplier: 2.0,
        label: "POST_MARKET",
      },
    };
  }

  /**
   * Get current time context
   * @returns {Object} Current time context
   */
  getCurrentTimeContext() {
    const now = new Date();
    const currentTime = this.formatTime(now);
    const currentDay = now.getDay();

    // Check if it's a weekend
    if (currentDay === 0 || currentDay === 6) {
      return {
        period: "WEEKEND",
        riskMultiplier: 0, // No trading on weekends
        label: "WEEKEND",
        isMarketOpen: false,
        message: "Market is closed for the weekend",
      };
    }

    // Check if it's a holiday (simplified - in practice, you'd check a holiday calendar)
    if (this.isHoliday(now)) {
      return {
        period: "HOLIDAY",
        riskMultiplier: 0, // No trading on holidays
        label: "HOLIDAY",
        isMarketOpen: false,
        message: "Market is closed for the holiday",
      };
    }

    // Find current time period
    for (const periodName in this.timePeriods) {
      const period = this.timePeriods[periodName];

      if (this.isTimeInRange(currentTime, period.start, period.end)) {
        return {
          period: periodName,
          riskMultiplier: period.riskMultiplier,
          label: period.label,
          isMarketOpen:
            periodName !== "PRE_MARKET" && periodName !== "POST_MARKET",
          message: this.getTimeMessage(periodName),
        };
      }
    }

    // Default to closed
    return {
      period: "CLOSED",
      riskMultiplier: 0,
      label: "CLOSED",
      isMarketOpen: false,
      message: "Market is closed",
    };
  }

  /**
   * Adjust risk based on time context
   * @param {number} baseRisk - Base risk value
   * @returns {number} Time-adjusted risk
   */
  adjustRiskForTime(baseRisk) {
    const timeContext = this.getCurrentTimeContext();
    return baseRisk * timeContext.riskMultiplier;
  }

  /**
   * Adjust position size based on time context
   * @param {number} baseSize - Base position size
   * @returns {number} Time-adjusted position size
   */
  adjustPositionSizeForTime(baseSize) {
    const timeContext = this.getCurrentTimeContext();

    // Inverse relationship with risk multiplier
    // Higher risk multiplier = smaller position size
    return baseSize / timeContext.riskMultiplier;
  }

  /**
   * Check if a signal should be filtered based on time
   * @param {Object} signal - Trading signal
   * @returns {Object} Filter result
   */
  filterSignalForTime(signal) {
    const timeContext = this.getCurrentTimeContext();

    // Always reject signals outside market hours
    if (!timeContext.isMarketOpen) {
      return {
        filtered: true,
        reason: `Market is closed: ${timeContext.message}`,
      };
    }

    // Apply time-specific filters
    switch (timeContext.period) {
      case "OPENING":
        // Filter low-confidence signals in opening auction
        if (signal.confidence < 0.7) {
          return {
            filtered: true,
            reason: `Low confidence signal (${signal.confidence}) filtered during opening period`,
          };
        }
        break;

      case "LUNCH":
        // Reduce activity during lunch
        if (signal.strength < 0.8) {
          return {
            filtered: true,
            reason: `Weak signal (${signal.strength}) filtered during lunch period`,
          };
        }
        break;

      case "CLOSING":
        // Only high-confidence signals near close
        if (signal.confidence < 0.8 || signal.strength < 0.8) {
          return {
            filtered: true,
            reason: `Low confidence/strength signal filtered during closing period`,
          };
        }
        break;
    }

    return {
      filtered: false,
      timeContext,
    };
  }

  /**
   * Get time until next market event
   * @returns {Object} Time until next event
   */
  getTimeUntilNextEvent() {
    const now = new Date();
    const currentTime = this.formatTime(now);
    const currentDay = now.getDay();

    // If it's weekend, time until Monday open
    if (currentDay === 0) {
      // Sunday
      const monday = new Date(now);
      monday.setDate(monday.getDate() + 1);
      monday.setHours(9, 15, 0, 0);

      return {
        event: "MARKET_OPEN",
        time: monday,
        minutesUntil: Math.floor((monday - now) / (1000 * 60)),
        message: "Market opens on Monday",
      };
    } else if (currentDay === 6) {
      // Saturday
      const monday = new Date(now);
      monday.setDate(monday.getDate() + 2);
      monday.setHours(9, 15, 0, 0);

      return {
        event: "MARKET_OPEN",
        time: monday,
        minutesUntil: Math.floor((monday - now) / (1000 * 60)),
        message: "Market opens on Monday",
      };
    }

    // Find next event on the current day
    const events = [
      { time: this.marketHours.open, event: "MARKET_OPEN" },
      { time: this.marketHours.lunchStart, event: "LUNCH_START" },
      { time: this.marketHours.lunchEnd, event: "LUNCH_END" },
      { time: this.marketHours.close, event: "MARKET_CLOSE" },
    ];

    for (const event of events) {
      if (currentTime < event.time) {
        const eventTime = new Date(now);
        const [hours, minutes] = event.time.split(":").map(Number);
        eventTime.setHours(hours, minutes, 0, 0);

        // If event time is earlier than current time, it's tomorrow
        if (eventTime < now) {
          eventTime.setDate(eventTime.getDate() + 1);
        }

        return {
          event: event.event,
          time: eventTime,
          minutesUntil: Math.floor((eventTime - now) / (1000 * 60)),
          message: `${event.event.replace("_", " ")} at ${event.time}`,
        };
      }
    }

    // If no events left today, next is tomorrow's open
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 15, 0, 0);

    return {
      event: "MARKET_OPEN",
      time: tomorrow,
      minutesUntil: Math.floor((tomorrow - now) / (1000 * 60)),
      message: "Market opens tomorrow",
    };
  }

  /**
   * Format time to HH:MM
   * @param {Date} date - Date object
   * @returns {string} Formatted time
   */
  formatTime(date) {
    return date.toTimeString().slice(0, 5);
  }

  /**
   * Check if time is in range
   * @param {string} currentTime - Current time in HH:MM format
   * @param {string} startTime - Start time in HH:MM format
   * @param {string} endTime - End time in HH:MM format
   * @returns {boolean} True if time is in range
   */
  isTimeInRange(currentTime, startTime, endTime) {
    const current = this.timeToMinutes(currentTime);
    const start = this.timeToMinutes(startTime);
    const end = this.timeToMinutes(endTime);

    return current >= start && current < end;
  }

  /**
   * Convert time string to minutes
   * @param {string} timeStr - Time in HH:MM format
   * @returns {number} Minutes since midnight
   */
  timeToMinutes(timeStr) {
    const [hours, minutes] = timeStr.split(":").map(Number);
    return hours * 60 + minutes;
  }

  /**
   * Check if date is a holiday
   * @param {Date} date - Date to check
   * @returns {boolean} True if it's a holiday
   */
  isHoliday(date) {
    // This is a simplified implementation
    // In practice, you'd check against a holiday calendar

    // Example holidays (simplified)
    const month = date.getMonth() + 1; // 1-12
    const day = date.getDate();

    // Diwali (example date - would change each year)
    if (month === 11 && day === 12) return true;

    // Holi (example date - would change each year)
    if (month === 3 && day === 25) return true;

    return false;
  }

  /**
   * Get time message for a period
   * @param {string} period - Time period
   * @returns {string} Time message
   */
  getTimeMessage(period) {
    switch (period) {
      case "PRE_MARKET":
        return "Pre-market session";
      case "OPENING":
        return "Opening auction - high volatility expected";
      case "MORNING":
        return "Regular trading hours - normal conditions";
      case "LUNCH":
        return "Lunch break - reduced activity";
      case "AFTERNOON":
        return "Afternoon session - moderate activity";
      case "CLOSING":
        return "Closing session - high volatility expected";
      case "POST_MARKET":
        return "Post-market session";
      default:
        return "Unknown time period";
    }
  }
}

// Singleton instance
const marketTimeContext = new MarketTimeContext();

module.exports = marketTimeContext;
