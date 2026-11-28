/**
 * Rate Limiter Middleware for Express API Gateway
 * ==============================================
 * Implements rate limiting for API endpoints using sliding window algorithm.
 */

import { Request, Response, NextFunction } from "express";
import { trustedProxyIp } from "../auth/ratelimit";

interface RateLimitInfo {
  count: number;
  resetTime: number;
  windowSize: number;
}

interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

export class RateLimiter {
  private static rateLimits = new Map<string, RateLimitInfo>();
  private static defaultConfig: RateLimitConfig = {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 100,
  };

  /**
   * Create Express middleware for rate limiting.
   */
  static middleware(config: Partial<RateLimitConfig> = {}): (req: Request, res: Response, next: NextFunction) => void {
    const configInstance = { ...this.defaultConfig, ...config };

    return (req: Request, res: Response, next: NextFunction) => {
      const key = this.getRateLimitKey(req);
      const now = Date.now();
      let limitInfo = this.rateLimits.get(key);

      // Clean up old entries
      if (limitInfo && limitInfo.resetTime < now) {
        this.rateLimits.delete(key);
        limitInfo = undefined;
      }

      if (!limitInfo) {
        limitInfo = {
          count: 1,
          resetTime: now + configInstance.windowMs,
          windowSize: configInstance.windowMs,
        };
        this.rateLimits.set(key, limitInfo);
      } else {
        limitInfo.count++;
      }

      // Check if limit exceeded
      if (limitInfo.count > configInstance.maxRequests) {
        return res.status(429).json({
          success: false,
          error: {
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many requests from this IP address",
            details: {
              limit: configInstance.maxRequests,
              remaining: configInstance.maxRequests - limitInfo.count,
              resetTime: new Date(limitInfo.resetTime).toISOString(),
            },
          },
          requestId: req.headers["x-request-id"] || "unknown",
        });
      }

      // Add rate limit headers
      res.setHeader("X-RateLimit-Limit", configInstance.maxRequests);
      res.setHeader("X-RateLimit-Remaining", configInstance.maxRequests - limitInfo.count);
      res.setHeader("X-RateLimit-Reset", new Date(limitInfo.resetTime).toISOString());

      next();
    };
  }

  /**
   * Get rate limit key from request.
   */
  private static getRateLimitKey(req: Request): string {
    // The configured reverse proxy overwrites X-Real-IP. Never use the
    // caller-controlled X-Forwarded-For chain or Express's configurable req.ip
    // (whose trust-proxy policy is deployment-specific) as a quota key.
    const rawRealIp = req.headers["x-real-ip"];
    const realIp = Array.isArray(rawRealIp) ? rawRealIp[0] : rawRealIp;
    return trustedProxyIp(realIp)
      ?? trustedProxyIp(req.socket?.remoteAddress)
      ?? "unknown";
  }

  /**
   * Clean up old rate limit entries.
   */
  static cleanup(): void {
    const now = Date.now();
    for (const [key, limitInfo] of this.rateLimits.entries()) {
      if (limitInfo.resetTime < now) {
        this.rateLimits.delete(key);
      }
    }
  }

  /**
   * Get current rate limit stats (for monitoring).
   */
  static getStats(): { totalKeys: number; activeKeys: number; limits: RateLimitInfo[] } {
    const now = Date.now();
    const activeLimits: RateLimitInfo[] = [];

    for (const limitInfo of this.rateLimits.values()) {
      if (limitInfo.resetTime >= now) {
        activeLimits.push(limitInfo);
      }
    }

    return {
      totalKeys: this.rateLimits.size,
      activeKeys: activeLimits.length,
      limits: activeLimits,
    };
  }
}