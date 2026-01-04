// src/api/routes/trades.js
const express = require("express");
const router = express.Router();
const { getPrismaClient } = require("../../config/database");

const prisma = getPrismaClient();

// Get all trades
router.get("/", async (req, res) => {
  try {
    const { status, symbol, limit = 50, offset = 0 } = req.query;

    const whereClause = {};
    if (status) {
      whereClause.status = status;
    }
    if (symbol) {
      whereClause.symbol = symbol;
    }

    const trades = await prisma.trade.findMany({
      where: whereClause,
      orderBy: {
        timestamp: "desc",
      },
      take: parseInt(limit),
      skip: parseInt(offset),
    });

    res.json(trades);
  } catch (error) {
    console.error("Error fetching trades:", error);
    res.status(500).json({ error: "Failed to fetch trades" });
  }
});

// Get trade by ID
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const trade = await prisma.trade.findUnique({
      where: { id },
    });

    if (!trade) {
      return res.status(404).json({ error: "Trade not found" });
    }

    res.json(trade);
  } catch (error) {
    console.error("Error fetching trade:", error);
    res.status(500).json({ error: "Failed to fetch trade" });
  }
});

// Close a trade
router.post("/:id/close", async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    // In a real implementation, you would call the execution engine
    // For now, we'll just update the trade status

    const trade = await prisma.trade.findUnique({
      where: { id },
    });

    if (!trade) {
      return res.status(404).json({ error: "Trade not found" });
    }

    if (trade.status !== "open") {
      return res.status(400).json({ error: "Trade is not open" });
    }

    // Update trade status
    const updatedTrade = await prisma.trade.update({
      where: { id },
      data: {
        status: "closed",
        exitTime: new Date(),
        exitReason: reason || {
          type: "manual",
          message: "Manual close",
          timestamp: new Date(),
        },
      },
    });

    res.json(updatedTrade);
  } catch (error) {
    console.error("Error closing trade:", error);
    res.status(500).json({ error: "Failed to close trade" });
  }
});

// Cancel a trade
router.post("/:id/cancel", async (req, res) => {
  try {
    const { id } = req.params;

    // In a real implementation, you would call the execution engine
    // For now, we'll just update the trade status

    const trade = await prisma.trade.findUnique({
      where: { id },
    });

    if (!trade) {
      return res.status(404).json({ error: "Trade not found" });
    }

    if (trade.status !== "pending") {
      return res.status(400).json({ error: "Trade is not pending" });
    }

    // Update trade status
    const updatedTrade = await prisma.trade.update({
      where: { id },
      data: {
        status: "cancelled",
        exitTime: new Date(),
        exitReason: {
          type: "cancelled",
          message: "Manual cancellation",
          timestamp: new Date(),
        },
      },
    });

    res.json(updatedTrade);
  } catch (error) {
    console.error("Error cancelling trade:", error);
    res.status(500).json({ error: "Failed to cancel trade" });
  }
});

module.exports = router;
