import "dotenv/config";
import http from "http";
import { Server } from "socket.io";
import app, { corsOriginValidator } from "./app.js";
import { connectDB } from "./config/db.js";
import { initSignalingSocket } from "./sockets/signalingSocket.js";
import { authenticateSocket } from "./sockets/socketAuth.js";
import { validateProductionSecurityConfig } from "./utils/tokenGenerator.js";

const PORT = process.env.PORT || 5858;

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO with WebRTC signaling
const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

io.use(authenticateSocket);

app.set("io", io);

// Attach signaling handlers
initSignalingSocket(io);

// Start server after DB connection
const startServer = async () => {
  try {
    // Fail fast at startup if required production secrets or admin passwords are weak/missing
    validateProductionSecurityConfig();

    await connectDB();

    server.listen(PORT, () => {
      console.log(`===============================================`);
      console.log(`🚀 RoseSparke Full-Stack Server running on port ${PORT}`);
      console.log(`💻 Web Application: http://localhost:${PORT}`);
      console.log(`🌐 Base API Gateway: http://localhost:${PORT}/api`);
      console.log(`📡 WebRTC Signaling & Socket.IO active`);
      console.log(`===============================================`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();
