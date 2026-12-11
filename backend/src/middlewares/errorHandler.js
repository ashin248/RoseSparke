/**
 * Centralized Error Handling Middleware
 */
export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  // Log path without query string (prevents leaking invite tokens or query secrets in logs)
  const safePath = req?.path || String(req?.url || "").split("?")[0] || "/";
  const safeErrName = err?.name || "Error";
  const safeErrMsg = err?.message || "Unknown error";
  console.error(`[Error] ${req?.method || "REQ"} ${safePath} (${safeErrName}): ${safeErrMsg}`);

  let statusCode = Number(err?.status || err?.statusCode);
  let publicMessage = err?.message || "Internal Server Error";
  let errorCode = err?.code;

  // Map common Mongoose & JSON parser errors cleanly to 4xx instead of leaking 500 stack traces
  if (err?.name === "ValidationError") {
    statusCode = 400;
    publicMessage = "Validation failed. Please check the submitted fields.";
    errorCode = errorCode || "VALIDATION_ERROR";
  } else if (err?.name === "CastError") {
    statusCode = 400;
    publicMessage = "Invalid identifier format.";
    errorCode = errorCode || "INVALID_ID";
  } else if (err?.code === 11000) {
    statusCode = 409;
    publicMessage = "A record with this value already exists.";
    errorCode = "DUPLICATE_KEY";
  } else if (err?.type === "entity.parse.failed") {
    statusCode = 400;
    publicMessage = "Invalid JSON payload.";
    errorCode = "INVALID_JSON";
  } else if (err?.type === "entity.too.large") {
    statusCode = 413;
    publicMessage = "Request payload is too large.";
    errorCode = "PAYLOAD_TOO_LARGE";
  }

  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    statusCode = 500;
  }

  const isProd = process.env.NODE_ENV === "production";
  const message =
    isProd && statusCode >= 500 ? "Internal Server Error" : publicMessage;

  if (err?.retryAfterSeconds !== undefined && err?.retryAfterSeconds !== null) {
    res.set("Retry-After", String(err.retryAfterSeconds));
  }

  return res.status(statusCode).json({
    success: false,
    message,
    ...(errorCode ? { code: errorCode } : {}),
    ...(err?.retryAfterSeconds !== undefined && err?.retryAfterSeconds !== null
      ? { retryAfterSeconds: err.retryAfterSeconds }
      : {}),
    ...(process.env.NODE_ENV === "development" && err?.stack ? { stack: err.stack } : {}),
  });
};

export default errorHandler;
