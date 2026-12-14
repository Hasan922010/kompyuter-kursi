import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import path from "path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import router from "./routes";
import { UPLOADS_DIR } from "./routes/upload";
import { requireAuth } from "./middlewares/auth";
import { logger } from "./lib/logger";

const app: Express = express();
const isProd = process.env.NODE_ENV === "production";

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
const corsOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);
if (corsOrigins.length > 0) {
  app.use(cors({ origin: corsOrigins, credentials: true }));
}
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionSecret = process.env.SESSION_SECRET;
if (isProd && !sessionSecret) {
  throw new Error("SESSION_SECRET environment variable is required in production.");
}

// shortcut: MemoryStore resets sessions on restart, switch to connect-pg-simple if multi-instance
app.use(
  session({
    secret: sessionSecret || "crm-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd ? "auto" : false,
      maxAge: 86400000,
    },
  }),
);

app.use("/api/uploads", (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  next();
}, express.static(UPLOADS_DIR));

app.use("/api", (req, res, next) => {
  if (req.path.startsWith("/auth/")) return next();
  if (
    req.method === "GET" &&
    (req.path === "/healthz" || req.path === "/settings" || req.path.startsWith("/uploads/"))
  ) {
    return next();
  }
  return requireAuth(req, res, next);
});

app.use("/api", router);

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const e = err as { code?: string; status?: number; message?: string; name?: string };
  req.log?.error({ err }, "Unhandled API error");
  if (e?.name === "MulterError") {
    const msg = e.code === "LIMIT_FILE_SIZE" ? "Fayl hajmi 5MB dan oshmasligi kerak" : "Fayl yuklash xatosi";
    return res.status(400).json({ error: msg });
  }
  if (e?.code === "23505") return res.status(409).json({ error: "Bunday yozuv allaqachon mavjud" });
  if (e?.code === "23503") return res.status(409).json({ error: "Bog'liq ma'lumot mavjudligi sababli bajarilmadi" });
  if (e?.code === "22P02") return res.status(400).json({ error: "Noto'g'ri ma'lumot formati" });
  const status = typeof e?.status === "number" && e.status >= 400 && e.status < 600 ? e.status : 500;
  const message = status < 500 && e?.message ? e.message : "Ichki server xatosi";
  return res.status(status).json({ error: message });
});

const staticDir =
  process.env.STATIC_DIR ||
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../crm/dist/public");
if (fs.existsSync(staticDir)) {
  app.use(express.static(staticDir));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

export default app;
