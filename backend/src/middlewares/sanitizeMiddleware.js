const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_SANITIZE_DEPTH = 20;

const isDangerousKey = (key) =>
  typeof key === "string" &&
  (key.startsWith("$") || key.includes(".") || FORBIDDEN_KEYS.has(key));

const isPlainOrArray = (value) => {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return true;
  if (value instanceof Date || value instanceof RegExp || Buffer.isBuffer(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Recursively strips MongoDB NoSQL operator keys ($...), dotted path keys (...),
 * and prototype-pollution keys from objects and arrays while guarding against
 * deeply nested JSON stack-overflow payloads.
 */
export const sanitizeValue = (value, seen = new WeakSet(), depth = 0) => {
  if (depth > MAX_SANITIZE_DEPTH) {
    const err = new Error("Request payload exceeds maximum nesting depth.");
    err.status = 400;
    err.code = "PAYLOAD_TOO_DEEP";
    throw err;
  }

  if (!isPlainOrArray(value)) {
    return value;
  }

  if (seen.has(value)) {
    return Array.isArray(value) ? [] : {};
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen, depth + 1));
  }

  const sanitized = {};
  for (const key of Object.keys(value)) {
    if (isDangerousKey(key)) {
      continue;
    }
    sanitized[key] = sanitizeValue(value[key], seen, depth + 1);
  }
  return sanitized;
};

const sanitizeRequestProperty = (req, prop) => {
  const current = req?.[prop];
  if (!current || typeof current !== "object") {
    return;
  }

  const sanitized = sanitizeValue(current);

  try {
    req[prop] = sanitized;
    if (req[prop] === sanitized) {
      return;
    }
  } catch {
    // Express 5+ exposes req.query as a getter-only property on IncomingMessage.
  }

  try {
    Object.defineProperty(req, prop, {
      value: sanitized,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } catch {
    for (const existingKey of Object.keys(current)) {
      delete current[existingKey];
    }
    if (sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)) {
      Object.assign(current, sanitized);
    }
  }
};

/**
 * Express middleware that sanitizes req.body, req.query, and req.params against NoSQL injection.
 * Must be mounted AFTER express.json({ verify }) so req.rawBody stays unmodified for webhook HMACs.
 */
export const sanitizeRequest = (req, _res, next) => {
  try {
    sanitizeRequestProperty(req, "body");
    sanitizeRequestProperty(req, "query");
    sanitizeRequestProperty(req, "params");
    next();
  } catch (err) {
    next(err);
  }
};

export default {
  sanitizeValue,
  sanitizeRequest,
};
