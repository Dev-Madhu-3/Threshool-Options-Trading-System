// src/api/routes/settings.js
const express = require("express");
const router = express.Router();

// Get current settings
router.get("/", async (req, res) => {
  try {
    // In a real implementation, you would fetch settings from a database or config file
    // For now, we'll return default settings

    const settings = {
      trading: {
        maxPositions: 5,
        maxPositionSize: 0.02,
        minRiskRewardRatio: 1.0,
        profitTarget: 0.5,
        stopLoss: 0.8,
        timeExit: 3,
        ivTarget: 0.3,
        oiUnwindThreshold: 0.4,
        liquidityWithdrawalThreshold: 0.5,
      },
      theories: {
        minConfluenceScore: 60,
        maxDaysToExpiry: 45,
        minDaysToExpiry: 1,
        minLiquidity: 100,
      },
      strikeSelection: {
        deltaTarget: 0.3,
        maxStrikeDistance: 0.1,
      },
    };

    res.json(settings);
  } catch (error) {
    console.error("Error fetching settings:", error);
    res.status(500).json({ error: "Failed to fetch settings" });
  }
});

// Update settings
router.post("/", async (req, res) => {
  try {
    const { trading, theories, strikeSelection } = req.body;

    // In a real implementation, you would update settings in a database or config file
    // For now, we'll just return the updated settings

    const updatedSettings = {
      trading: trading || {},
      theories: theories || {},
      strikeSelection: strikeSelection || {},
    };

    res.json(updatedSettings);
  } catch (error) {
    console.error("Error updating settings:", error);
    res.status(500).json({ error: "Failed to update settings" });
  }
});

module.exports = router;
