import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import routes from "./routes/index.js";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import hostRoutes from "./routes/hostRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import rewardRoutes from "./routes/rewardRoutes.js";
import { sanitizeRequest } from "./middlewares/sanitizeMiddleware.js";
import { errorHandler } from "./middlewares/errorHandler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

const trustProxyEnv = process.env.TRUST_PROXY_HOPS;
app.set(
  "trust proxy",
  trustProxyEnv !== undefined &&
    trustProxyEnv !== "" &&
    Number.isFinite(Number(trustProxyEnv))
    ? Number(trustProxyEnv)
    : process.env.NODE_ENV === "production"
    ? 1
    : 0
);

// Security and utility middlewares with strict Content Security Policy
const isProdEnv = process.env.NODE_ENV === "production";
const allowSandboxCsp =
  !isProdEnv || String(process.env.ALLOW_SANDBOX_IN_PROD || "").toLowerCase() === "true";

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "https://accounts.google.com/gsi/client",
          "https://sdk.cashfree.com",
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
          "https://accounts.google.com",
        ],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: [
          "'self'",
          "wss:",
          "https://accounts.google.com",
          "https://api.cashfree.com",
          ...(allowSandboxCsp ? ["https://sandbox.cashfree.com"] : []),
          ...(isProdEnv
            ? []
            : ["ws:", "http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*"]),
        ],
        frameSrc: [
          "'self'",
          "https://accounts.google.com",
          "https://sdk.cashfree.com",
          "https://api.cashfree.com",
          ...(allowSandboxCsp ? ["https://sandbox.cashfree.com"] : []),
        ],
        formAction: [
          "'self'",
          "https://api.cashfree.com",
          ...(allowSandboxCsp ? ["https://sandbox.cashfree.com"] : []),
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginResourcePolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  })
);

const PRIVATE_LAN_192_REGEX = /^192\.168\.\d{1,3}\.\d{1,3}$/;
const PRIVATE_LAN_10_REGEX = /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

const normalizeOrigin = (value) => {
  if (!value || typeof value !== "string") return "";
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
};

const getConfiguredAllowedOrigins = () => {
  const origins = new Set();
  const clientUrl = normalizeOrigin(process.env.CLIENT_URL);
  if (clientUrl) {
    origins.add(clientUrl);
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const rawEntry of process.env.ALLOWED_ORIGINS.split(",")) {
      const normalized = normalizeOrigin(rawEntry);
      if (normalized) {
        origins.add(normalized);
      }
    }
  }
  return origins;
};

export const isAllowedOrigin = (origin) => {
  // Allow requests with no origin (mobile apps, curl, server-to-server, same-origin GET)
  if (!origin) return true;
  if (typeof origin !== "string" || origin.endsWith("/")) return false;

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  // Enforce strict origin-only format (http/https scheme, no credentials/path/query/hash)
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    return false;
  }

  // Always allow configured CLIENT_URL and ALLOWED_ORIGINS entries
  const configuredOrigins = getConfiguredAllowedOrigins();
  if (configuredOrigins.has(parsed.origin)) {
    return true;
  }

  // Allow localhost, 127.0.0.1, and private LAN (http://192.168.* / http://10.*) only outside production
  if (process.env.NODE_ENV !== "production") {
    const { protocol, hostname } = parsed;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return true;
    }
    if (
      protocol === "http:" &&
      (PRIVATE_LAN_192_REGEX.test(hostname) || PRIVATE_LAN_10_REGEX.test(hostname))
    ) {
      return true;
    }
  }

  return false;
};

export const corsOriginValidator = (origin, callback) => {
  if (isAllowedOrigin(origin)) {
    return callback(null, true);
  }
  const corsError = new Error("Not allowed by CORS");
  corsError.status = 403;
  return callback(corsError);
};

app.use(
  cors({
    origin: corsOriginValidator,
    credentials: true,
  })
);

app.use(cookieParser());
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      if (buf && buf.length > 0) {
        req.rawBody = buf.toString("utf8");
      }
    },
  })
);
app.use(
  express.urlencoded({
    extended: true,
    limit: "2mb",
    verify: (req, _res, buf) => {
      if (!req.rawBody && buf && buf.length > 0) {
        req.rawBody = buf.toString("utf8");
      }
    },
  })
);
app.use(sanitizeRequest);

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

// Static files for uploads (strictly allowlisted raster images only; blocks HTML/SVG/JS XSS)
const uploadsPath = path.join(__dirname, "../uploads");
const SAFE_UPLOAD_EXT_REGEX = /\.(png|jpe?g|webp|gif)$/i;
app.use(
  "/uploads",
  (req, res, next) => {
    if (!SAFE_UPLOAD_EXT_REGEX.test(req.path)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden file type.",
      });
    }
    return next();
  },
  express.static(uploadsPath, {
    dotfiles: "deny",
    index: false,
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; sandbox");
    },
  })
);

// ---------------------------------------------------------------------------
// 1. Mount Primary API Gateway under /api
// ---------------------------------------------------------------------------
app.use("/api", routes);

// ---------------------------------------------------------------------------
// 2. Dual-Mode Content-Negotiation Routing Bridge for Root Endpoints:
//    - /auth, /admin, /host, /hosts, /payments
//
//    If an API client or test suite calls these paths (POST, PUT, DELETE,
//    or GET with Accept: application/json / curl / Postman), execute backend API router.
//    If a browser navigates via GET with Accept: text/html, pass to SPA static handler.
// ---------------------------------------------------------------------------
const hasQueryFlag = (value, expected) => {
  if (Array.isArray(value)) {
    return value.some((item) => String(item).toLowerCase() === expected);
  }
  return String(value || "").toLowerCase() === expected;
};

const isExplicitApiRequest = (req) => {
  if (req.method !== "GET") return true;
  if (
    hasQueryFlag(req.query?.format, "json") ||
    hasQueryFlag(req.query?.json, "true") ||
    Boolean(req.headers["x-requested-with"])
  ) {
    return true;
  }
  const accept = String(req.headers.accept || "").toLowerCase();
  return accept.includes("application/json");
};

const isHtmlBrowserNavigation = (req) => {
  if (req.method !== "GET") return false;
  if (isExplicitApiRequest(req)) return false;
  const accept = String(req.headers.accept || "").toLowerCase();
  return accept.includes("text/html");
};

const isPrefixPath = (reqPath, prefix) =>
  reqPath === prefix || reqPath.startsWith(`${prefix}/`);

const rootApiBridge = (subRouter) => (req, res, next) => {
  res.vary("Accept");
  if (isExplicitApiRequest(req)) {
    req.isBridgedApiRequest = true;
    return subRouter(req, res, next);
  }
  if (isHtmlBrowserNavigation(req)) {
    return next(); // Pass cleanly to React SPA index.html handler
  }
  // Non-HTML GET requests (e.g., curl / Postman / API clients sending Accept: */*)
  req.isBridgedApiRequest = true;
  return subRouter(req, res, next);
};

app.use("/auth", rootApiBridge(authRoutes));
app.use("/admin", rootApiBridge(adminRoutes));
app.use("/host", rootApiBridge(hostRoutes));
app.use("/hosts", rootApiBridge(hostRoutes));
app.use("/payments", rootApiBridge(paymentRoutes));
app.use("/rewards", rootApiBridge(rewardRoutes));

// ---------------------------------------------------------------------------
// 3. Production Frontend Serving (Serve built React app from frontend/dist)
// ---------------------------------------------------------------------------
const candidateDistPaths = [
  path.resolve(__dirname, "../../frontend/dist"),
  path.resolve(__dirname, "../frontend/dist"),
  path.resolve(__dirname, "../dist"),
];

const frontendDistPath = candidateDistPaths.find(
  (p) => fs.existsSync(p) && fs.existsSync(path.join(p, "index.html"))
);

if (frontendDistPath) {
  console.log(`[Frontend Serving] Connected to frontend dist: ${frontendDistPath}`);
  
  // Serve static assets (JS, CSS, images, icons)
  app.use(express.static(frontendDistPath));

  // Catch-all route to serve index.html for client-side routing (React Router)
  app.get("*", (req, res, next) => {
    if (
      isPrefixPath(req.path, "/api") ||
      isPrefixPath(req.path, "/uploads") ||
      isPrefixPath(req.path, "/socket.io") ||
      req.isBridgedApiRequest ||
      isExplicitApiRequest(req) ||
      !req.accepts("html") ||
      req.path.includes(".")
    ) {
      return next();
    }
    res.sendFile(path.join(frontendDistPath, "index.html"));
  });
} else {
  if (!isProdEnv) {
    console.warn("[Frontend Serving] Warning: frontend/dist not found. Run 'npm run build' inside frontend.");
  }
  app.get("/", (_req, res) => {
    res.json({
      success: true,
      status: "online",
      app: "RoseSparke Real-Time Calling Server",
      api: "/api",
      timestamp: new Date().toISOString(),
    });
  });
}

// Structured JSON 404 handler for unmatched API / bridged requests
app.use((req, res, next) => {
  if (
    isPrefixPath(req.path, "/api") ||
    req.isBridgedApiRequest ||
    isExplicitApiRequest(req)
  ) {
    return res.status(404).json({
      success: false,
      message: `API endpoint not found: ${req.method} ${req.path}`,
    });
  }
  return next();
});

// Centralized error handler
app.use(errorHandler);

export default app;