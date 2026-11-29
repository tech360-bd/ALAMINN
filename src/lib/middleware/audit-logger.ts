/**
 * Audit Logger Middleware for Express API Gateway
 * ==============================================
 * Structured audit logging for API requests, responses, and errors.
 */

import { Request, Response, NextFunction } from "express";
import { trustedProxyIp } from "../auth/ratelimit";

export interface AuditLogEntry {
  timestamp: string;
  requestId: string;
  method: string;
  path: string;
  ip: string;
  userAgent?: string;
  userId?: string;
  role?: string;
  statusCode?: number;
  responseTime?: number;
  requestBody?: unknown;
  responseBody?: unknown;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditLoggerConfig {
  logRequests?: boolean;
  logResponses?: boolean;
  logErrors?: boolean;
  excludePaths?: string[];
  maxBodyLength?: number;
}

function incrementSafeCount<Key extends string | number>(counts: Record<Key, number>, key: Key): void {
  const current = Object.hasOwn(counts, key) ? counts[key] : 0;
  Object.defineProperty(counts, key, {
    value: current + 1,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function defineSafeProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export class AuditLogger {
  private static config: AuditLoggerConfig = {
    logRequests: true,
    logResponses: true,
    logErrors: true,
    excludePaths: ["/health", "/health/detailed"],
    maxBodyLength: 10000,
  };

  private static logBuffer: AuditLogEntry[] = [];
  private static maxBufferSize = 1000;

  /**
   * Initialize audit logger with configuration.
   */
  static configure(config: AuditLoggerConfig): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Create Express middleware for audit logging.
   */
  static audit(): (req: Request, res: Response, next: NextFunction) => void {
    return (req: Request, res: Response, next: NextFunction) => {
      const startTime = Date.now();
      const rawId = req.headers["x-request-id"];
      const requestId = (Array.isArray(rawId) ? rawId[0] : rawId) || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      // Add request ID to headers for tracking
      req.headers["x-request-id"] = requestId;
      res.setHeader("X-Request-ID", requestId);

      // Skip excluded paths
      const reqPath = req.path || req.url || "";
      if (this.config.excludePaths && this.config.excludePaths.some(p => reqPath === p || reqPath.startsWith(p))) {
        return next();
      }

      // Capture request body (with size limit)
      let requestBody: unknown;
      if (this.config.logRequests && req.body) {
        requestBody = this.sanitizeBody(req.body);
      }

      // Capture response body
      const originalSend = res.send;
      let responseBody: unknown;

      res.send = ((body: unknown): Response => {
        if (AuditLogger.config.logResponses) {
          try {
            const parsed = typeof body === "string" ? JSON.parse(body) : body;
            responseBody = AuditLogger.sanitizeBody(parsed);
          } catch {
            responseBody = body;
          }
        }
        return originalSend.call(res, body);
      });

      // Log on finish
      res.on("finish", () => {
        const responseTime = Date.now() - startTime;
        const finishPath = req.path || req.url || "";

        // Skip excluded paths
        if (this.config.excludePaths && this.config.excludePaths.some(p => finishPath === p || finishPath.startsWith(p))) {
          return;
        }

        const logEntry: AuditLogEntry = {
          timestamp: new Date().toISOString(),
          requestId,
          method: req.method || "GET",
          path: finishPath,
          ip: this.getClientIp(req),
          userAgent: req.headers["user-agent"],
          userId: req.userId,
          role: req.role,
          statusCode: res.statusCode,
          responseTime,
          requestBody,
          responseBody,
          metadata: {
            query: req.query,
            params: req.params,
          },
        };

        this.writeLog(logEntry);
      });

      next();
    };
  }

  /**
   * Log an error.
   */
  static logError(req: Request, error: Error): void {
    if (!this.config.logErrors) return;

    const requestId = req.headers["x-request-id"] as string || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const logEntry: AuditLogEntry = {
      timestamp: new Date().toISOString(),
      requestId,
      method: req.method || "GET",
      path: req.path || req.url || "",
      ip: this.getClientIp(req),
      userAgent: req.headers["user-agent"],
      userId: req.userId,
      role: req.role,
      statusCode: 500,
      error: error.message,
      metadata: {
        stack: error.stack,
        name: error.name,
      },
    };

    this.writeLog(logEntry);
  }

  /**
   * Log a custom request.
   */
  static logRequest(req: Request, metadata: Record<string, unknown> = {}): void {
    if (!this.config.logRequests) return;

    const requestId = req.headers["x-request-id"] as string || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const logEntry: AuditLogEntry = {
      timestamp: new Date().toISOString(),
      requestId,
      method: req.method || "GET",
      path: req.path || req.url || "",
      ip: this.getClientIp(req),
      userAgent: req.headers["user-agent"],
      userId: req.userId,
      role: req.role,
      metadata,
    };

    this.writeLog(logEntry);
  }

  /**
   * Log a custom response.
   */
  static logResponse(req: Request, metadata: Record<string, unknown> = {}): void {
    if (!this.config.logResponses) return;

    const requestId = req.headers["x-request-id"] as string || `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const logEntry: AuditLogEntry = {
      timestamp: new Date().toISOString(),
      requestId,
      method: req.method || "GET",
      path: req.path || req.url || "",
      ip: this.getClientIp(req),
      userAgent: req.headers["user-agent"],
      userId: req.userId,
      role: req.role,
      metadata,
    };

    this.writeLog(logEntry);
  }

  /**
   * Get recent audit logs.
   */
  static getLogs(limit = 100): AuditLogEntry[] {
    return this.logBuffer.slice(-limit);
  }

  /**
   * Get audit log statistics.
   */
  static getStats(): {
    totalLogs: number;
    byStatusCode: Record<number, number>;
    byMethod: Record<string, number>;
    byPath: Record<string, number>;
    avgResponseTime: number;
    errorCount: number;
  } {
    const logs = this.logBuffer;
    const byStatusCode = Object.create(null) as Record<number, number>;
    const byMethod = Object.create(null) as Record<string, number>;
    const byPath = Object.create(null) as Record<string, number>;
    let totalResponseTime = 0;
    let responseCount = 0;
    let errorCount = 0;

    for (const log of logs) {
      if (log.statusCode) {
        incrementSafeCount(byStatusCode, log.statusCode);
        if (log.statusCode >= 400) errorCount++;
      }
      incrementSafeCount(byMethod, log.method);
      incrementSafeCount(byPath, log.path);
      if (log.responseTime) {
        totalResponseTime += log.responseTime;
        responseCount++;
      }
    }

    return {
      totalLogs: logs.length,
      byStatusCode,
      byMethod,
      byPath,
      avgResponseTime: responseCount > 0 ? totalResponseTime / responseCount : 0,
      errorCount,
    };
  }

  /**
   * Clear audit logs.
   */
  static clear(): void {
    this.logBuffer = [];
  }

  /**
   * Sanitize request/response body for logging.
   */
  private static sanitizeBody(body: unknown): unknown {
    if (!body) return body;

    const sanitized = JSON.parse(JSON.stringify(body));
    const maxLength = this.config.maxBodyLength || 10000;

    // Recursively sanitize sensitive fields
    const sensitiveFields = ["password", "token", "secret", "apiKey", "authorization", "auth", "credential"];
    const sanitize = (obj: unknown): unknown => {
      if (typeof obj !== "object" || obj === null) return obj;

      if (Array.isArray(obj)) {
        return obj.map(sanitize);
      }

      const result = Object.create(null) as Record<string, unknown>;
      for (const [key, value] of Object.entries(obj)) {
        const safeValue = sensitiveFields.some(f => key.toLowerCase().includes(f))
          ? "[REDACTED]"
          : typeof value === "object" && value !== null
            ? sanitize(value)
            : value;
        defineSafeProperty(result, key, safeValue);
      }
      return result;
    };

    const result = sanitize(sanitized);

    // Truncate if too large
    const jsonString = JSON.stringify(result);
    if (jsonString.length > maxLength) {
      return { ...(result as Record<string, unknown>), _truncated: true, _originalLength: jsonString.length };
    }

    return result;
  }

  /**
   * Get client IP address.
   */
  private static getClientIp(req: Request): string {
    const rawRealIp = req.headers["x-real-ip"];
    const realIp = Array.isArray(rawRealIp) ? rawRealIp[0] : rawRealIp;
    // Avoid Express's configurable req.ip; deployments can set an unsafe
    // trust-proxy policy. The socket address is the unforwarded peer fallback.
    return trustedProxyIp(realIp)
      ?? trustedProxyIp(req.socket?.remoteAddress)
      ?? "unknown";
  }

  /**
   * Write log entry to buffer.
   */
  private static writeLog(entry: AuditLogEntry): void {
    this.logBuffer.push(entry);

    // Trim buffer if too large
    if (this.logBuffer.length > this.maxBufferSize) {
      this.logBuffer = this.logBuffer.slice(-this.maxBufferSize);
    }

    // Keep development console output free of request-controlled values; the
    // full structured entry remains available in getLogs() for inspection.
    if (process.env.NODE_ENV !== "production") {
      console.log("[AUDIT] request entry recorded");
    }
  }
}
