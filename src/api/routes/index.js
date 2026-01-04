// src/api/routes/index.js
const express = require("express");
const router = express.Router();

// Import route modules
const tradesRouter = require("./trades");
const analyticsRouter = require("./analytics");
const settingsRouter = require("./settings");

// Use route modules
router.use("/trades", tradesRouter);
router.use("/analytics", analyticsRouter);
router.use("/settings", settingsRouter);

// Health check endpoint
router.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date() });
});

module.exports = router;
