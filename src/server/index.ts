import express, { type Express, type Request, type Response, type NextFunction } from "express";
import { createServer, type Server } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { v4 as uuid } from "uuid";
import { CONFIG, parseConfig } from "./config.js";
import { createRouter } from "./routes.js";
import { invalidRequestError } from "./errors.js";
import { drainGlobalPool, prewarmGlobalPool } from "../subprocess/pool.js";
import { drainGlobalSessions } from "../subprocess/session-pool.js";
import { trace, traceError } from "./trace.js";

export interface ServerOptions {
  host?: string;
  port?: number;
  maxBodySize?: string;
}

let serverInstance: Server | null = null;

export function createApp(options: Pick<ServerOptions, "maxBodySize"> = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  if (CONFIG.cors) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const origin = req.header("origin");
      if (origin && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "content-type, authorization, x-request-id, x-codex-proxy-session");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      }
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
      next();
    });
  }
  const key = process.env.CODEX_PROXY_API_KEY?.trim();
  if (key) {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    const expected = digest(key);
    app.use((req: Request, res: Response, next: NextFunction) => {
      const token = /^Bearer +([^\s]+)$/i.exec(req.get("authorization") ?? "")?.[1];
      if (!token || !timingSafeEqual(digest(token), expected)) {
        res.setHeader("WWW-Authenticate", "Bearer");
        res.status(401).json({
          error: { message: "Missing or invalid API key", type: "authentication_error", code: "invalid_api_key" },
        });
        return;
      }
      delete req.headers.authorization;
      next();
    });
  }
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = req.header("x-request-id") || uuid().replace(/-/g, "").slice(0, 24);
    res.locals.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    const started = Date.now();
    trace("http.request.start", {
      requestId,
      method: req.method,
      path: req.path,
      originalUrl: req.originalUrl,
      query: req.query,
      headers: req.headers,
      ip: req.ip,
    });
    res.on("finish", () => {
      trace("http.request.finish", {
        requestId,
        method: req.method,
        path: req.path,
        originalUrl: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Date.now() - started,
        responseHeaders: res.getHeaders(),
      });
      if (CONFIG.debug) {
        console.error(`[codex-proxy] req_id=${requestId} method=${req.method} path=${req.path} status=${res.statusCode} duration_ms=${Date.now() - started}`);
      }
    });
    next();
  });
  app.use(express.json({ limit: options.maxBodySize || CONFIG.maxBodySize }));
  app.use(createRouter());
  app.use((_req: Request, res: Response) => {
    const body = invalidRequestError("Not found");
    body.error.code = "not_found";
    res.status(404).json(body);
  });
  return app;
}

export async function startServer(options: ServerOptions = {}) {
  const cfg = parseConfig(process.env);
  const host = options.host || cfg.host;
  if (!["127.0.0.1", "::1", "localhost"].includes(host) && !process.env.CODEX_PROXY_API_KEY?.trim()) {
    throw new Error("Set CODEX_PROXY_API_KEY before binding to a non-loopback address");
  }
  const port = options.port ?? cfg.port;
  const app = createApp(options);

  trace("server.start.request", { host, port, options, config: cfg });
  return new Promise<{ app: Express; server: Server; host: string; port: number }>((resolve, reject) => {
    const server = createServer(app);
    serverInstance = server;
    server.once("error", (err) => {
      traceError("server.start.error", err, { host, port });
      reject(err);
    });
    server.listen(port, host, () => {
      trace("server.start.listen", { host, port });
      prewarmGlobalPool();
      resolve({ app, server, host, port });
    });
  });
}

export async function stopServer(graceMs = CONFIG.shutdownGraceMs): Promise<void> {
  if (!serverInstance) return;
  trace("server.stop.request", { graceMs });
  const server = serverInstance;
  serverInstance = null;
  drainGlobalPool();
  drainGlobalSessions();

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      server.closeAllConnections?.();
      resolve();
    }, graceMs);
    server.close((err) => {
      clearTimeout(timer);
      if (err) {
        traceError("server.stop.error", err, { graceMs });
        reject(err);
      } else {
        trace("server.stop.closed", { graceMs });
        resolve();
      }
    });
  });
}
