import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env-config.js";
import { logger, morganStream } from "./config/logger.js";
import { csrfProtection } from "./middlewares/csrf.middleware.js";
import { ErrorHandler } from "./middlewares/error-handler.middleware.js";
import { apiRateLimiter } from "./middlewares/rate-limit.middleware.js";
import { createV1Router } from "./routes/v1.routes.js";

export function createApp() {
  const app = express();

  if (env.trustProxyHops > 0) {
    app.set("trust proxy", env.trustProxyHops);
  }

  app.use("/api", apiRateLimiter);
  app.use(express.json());

  const origins = [
    "https://jokko-business.com",
    "https://www.jokko-business.com",
    "http://localhost:4200",
    "http://localhost:5173",
  ];
  const allowedOrigins = env.mode === "production" ? origins : true;

  app.use(
    cors({
      origin:
        env.mode === "production"
          ? (origin, callback) => {
              if (!origin || origins.includes(origin)) {
                callback(null, true);
              } else {
                callback(new Error("Bloqué par CORS"));
              }
            }
          : allowedOrigins,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
      credentials: true,
      exposedHeaders: [
        "RateLimit-Limit",
        "RateLimit-Remaining",
        "RateLimit-Reset",
        "Retry-After",
        "X-API-Version",
        "Deprecation",
        "Link",
      ],
    }),
  );

  app.use(
    morgan(env.mode === "production" ? "combined" : "dev", {
      stream: morganStream,
    }),
  );
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  // Empêche les moteurs de recherche d'indexer les réponses JSON de l'API
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });

  app.get("/", (_req: Request, res: Response) => {
    res.json({
      message: "Jokko Business API v1",
      version: "v1",
      basePath: "/api/v1",
      status: "running",
    });
  });

  const v1Router = createV1Router();

  // Route principale versionnée : /api/v1/*
  app.use(
    "/api/v1",
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader("X-API-Version", "v1");
      next();
    },
    csrfProtection,
    v1Router,
  );

  // Alias de compatibilité temporaire : /api/* (évite toute coupure lors du déploiement back/front)
  app.use(
    "/api",
    (req: Request, res: Response, next: NextFunction) => {
      if (req.path === "/v1" || req.path.startsWith("/v1/")) {
        return next();
      }
      res.setHeader("X-API-Version", "v1");
      res.setHeader("Deprecation", "true");
      res.setHeader("Link", '</api/v1>; rel="successor-version"');
      return csrfProtection(req, res, () => v1Router(req, res, next));
    },
  );

  app.use((req: Request, res: Response) => {
    logger.warn(`404 — Route non trouvée : ${req.method} ${req.originalUrl}`);
    res.status(404).json({ message: `Route non trouvée : ${req.originalUrl}` });
  });

  app.use(ErrorHandler);

  return app;
}

export const app = createApp();
