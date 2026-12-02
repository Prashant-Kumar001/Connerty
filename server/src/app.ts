import { randomUUID } from "node:crypto";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import hpp from "hpp";
import mongoose from "mongoose";
import pinoHttp from "pino-http";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { csrfProtection, originCheck } from "./middleware/csrf";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { globalLimiter } from "./middleware/rateLimit";
import { sanitizeInput } from "./middleware/sanitize";
import routes from "./routes";
import { ok } from "./utils/response";

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  // Number of reverse proxies in front of us: needed so req.ip (rate limits, audit log) is the real client.
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader("X-Request-Id", id);
        return (
          (req.headers["x-request-id"] as string | undefined)?.slice(0, 64) ??
          id
        );
      },
      autoLogging: { ignore: (req) => req.url === "/health" },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500
          ? "error"
          : res.statusCode >= 400
            ? "warn"
            : "info",
      serializers: {
        // Log the route, never the query string (it can carry tokens or search terms).
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: String(req.url).split("?")[0],
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  // This service only emits JSON, so the CSP can forbid everything.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
      hsts: env.isProd
        ? { maxAge: 63072000, includeSubDomains: true, preload: true }
        : false,
    }),
  );
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-Id"],
      exposedHeaders: [
        "X-Request-Id",
        "RateLimit",
        "RateLimit-Policy",
        "Retry-After",
      ],
      maxAge: 600,
    }),
  );
  app.use(compression());

  // Health probes are cheap and unauthenticated; they sit before the rate limiter on purpose.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/api/health", (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503);
    ok(res, {
      status: dbReady ? "ok" : "degraded",
      db: dbReady ? "up" : "down",
      uptime: Math.round(process.uptime()),
    });
  });

  app.use("/api", globalLimiter);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(hpp());
  app.use(sanitizeInput);
  app.use("/api", originCheck, csrfProtection);

  app.use("/api", routes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
