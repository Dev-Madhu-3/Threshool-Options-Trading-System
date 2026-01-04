// src/config/redis.js
const redis = require("redis");

let client;

function getRedisClient() {
  if (!client) {
    client = redis.createClient({
      url: process.env.REDIS_URL || "redis://localhost:6379",
    });

    client.on("error", (err) => {
      console.error("Redis Client Error:", err);
    });

    client.on("connect", () => {
      console.log("Redis Client Connected");
    });
  }
  return client;
}

async function initRedis() {
  const client = getRedisClient();

  try {
    await client.connect();
    console.log("Redis connected successfully");
  } catch (error) {
    console.error("Redis connection failed:", error);
    throw error;
  }
}

async function publishToRedis(channel, message) {
  const client = getRedisClient();

  try {
    await client.publish(channel, JSON.stringify(message));
  } catch (error) {
    console.error("Error publishing to Redis:", error);
  }
}

async function subscribeToRedis(pattern, callback) {
  const client = getRedisClient();

  try {
    const subscriber = client.duplicate();
    await subscriber.connect();

    await subscriber.pSubscribe(pattern, (message, subscribedChannel) => {
      callback(subscribedChannel, message);
    });

    console.log(`Subscribed to Redis pattern: ${pattern}`);
  } catch (error) {
    console.error("Error subscribing to Redis:", error);
  }
}

module.exports = {
  getRedisClient,
  initRedis,
  publishToRedis,
  subscribeToRedis,
};
