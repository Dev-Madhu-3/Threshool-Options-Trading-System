// src/app.js
const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const { PrismaClient } = require("@prisma/client");
const redis = require("redis");
const cors = require("cors");

const dataIngestion = require("./data/dataIngestion");
const { startTradingEngine } = require("./core/tradingEngine");
const apiRoutes = require("./api/routes/index");
const { initDatabase } = require("./config/database");
const { initRedis } = require("./config/redis");

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize services
const prisma = new PrismaClient();
const redisClient = redis.createClient();

// API Routes
app.use("/api", apiRoutes);

// WebSocket connection
io.on("connection", (socket) => {
  console.log("Client connected to WebSocket");

  socket.on("disconnect", () => {
    console.log("Client disconnected from WebSocket");
  });
});

// Initialize services and start server
async function initializeApp() {
  try {
    // Initialize database
    await initDatabase();

    // Initialize Redis
    await initRedis();

    // Start data ingestion
    dataIngestion.start(io);

    // Start trading engine
    startTradingEngine(io, prisma, redisClient);

    const PORT = process.env.PORT || 3000;
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to initialize application:", error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on("SIGINT", async () => {
  console.log("Shutting down gracefully...");
  await prisma.$disconnect();
  await redisClient.quit();
  process.exit(0);
});

initializeApp();

module.exports = { app, io };
