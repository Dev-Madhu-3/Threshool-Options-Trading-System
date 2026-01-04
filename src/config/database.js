// src/config/database.js
const { PrismaClient } = require("@prisma/client");

let prisma;

function getPrismaClient() {
  if (!prisma) {
    prisma = new PrismaClient({
      log: ["query", "info", "warn", "error"],
    });
  }
  return prisma;
}

async function initDatabase() {
  const prisma = getPrismaClient();

  try {
    // Test database connection
    await prisma.$connect();
    console.log("Database connected successfully");
  } catch (error) {
    console.error("Database connection failed:", error);
    throw error;
  }
}

module.exports = {
  getPrismaClient,
  initDatabase,
};
