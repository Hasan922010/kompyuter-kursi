import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import path from "path";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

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
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || "crm-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, maxAge: 86400000 },
  }),
);

app.use("/api/uploads", express.static(path.join(process.cwd(), "uploads")));

app.use("/api", (req, res, next) => {
  if (req.method === "GET") return next();
  if (req.path.startsWith("/auth/") || req.path.startsWith("/uploads/") || req.path.startsWith("/storage/")) return next();
  const userId = (req.session as any)?.userId;
  if (!userId) return res.status(401).json({ error: "Kirish talab etiladi. Iltimos tizimga kiring." });
  next();
});

app.use("/api", router);

export default app;
