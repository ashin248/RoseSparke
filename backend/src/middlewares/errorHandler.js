/**
 * Centralized Error Handling Middleware
 */
export const errorHandler = (err, req, res, _next) => {
  console.error(`[Error] ${req.method} ${req.url}:`, err);

  const statusCode = err.status || err.statusCode || 500;
  const isProd = process.env.NODE_ENV === "production";
  const message =
    isProd && statusCode >= 500
      ? "Internal Server Error"
      : err.message || "Internal Server Error";

  if (err.retryAfterSeconds !== undefined && err.retryAfterSeconds !== null) {
    res.set("Retry-After", String(err.retryAfterSeconds));
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(err.code ? { code: err.code } : {}),
    ...(err.retryAfterSeconds !== undefined && err.retryAfterSeconds !== null
      ? { retryAfterSeconds: err.retryAfterSeconds }
      : {}),
    ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
  });
};

export default errorHandler;
