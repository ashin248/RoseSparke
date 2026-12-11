import mongoose from "mongoose";

let listenersAttached = false;

/**
 * MongoDB connection manager with production URI enforcement and clean logging.
 */
export const connectDB = async () => {
  try {
    const isProd = process.env.NODE_ENV === "production";
    const configuredUri = String(process.env.MONGO_URI || "").trim();

    if (isProd && !configuredUri) {
      throw new Error(
        "MONGO_URI environment variable is required in production (localhost fallback is disabled)."
      );
    }

    const mongoUri = configuredUri || "mongodb://127.0.0.1:27017/rosesparke_db";

    if (!listenersAttached) {
      listenersAttached = true;
      mongoose.connection.on("error", (err) => {
        console.error("[Database] MongoDB connection error:", err?.message || err);
      });

      mongoose.connection.on("disconnected", () => {
        console.warn("[Database] MongoDB disconnected. Attempting reconnect...");
      });
    }

    const conn = await mongoose.connect(mongoUri);
    console.log(`[Database] MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);

    return conn;
  } catch (error) {
    console.error(`[Database Error] Connection failed: ${error.message}`);
    process.exit(1);
  }
};

export default connectDB;
