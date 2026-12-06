import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable, permissionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { LoginBody } from "@workspace/api-zod";

const router = Router();

// shortcut: in-memory login throttle resets on restart, move to Redis if multi-instance
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const loginFails = new Map<string, { count: number; resetAt: number }>();

function checkLoginLimit(key: string): boolean {
  const now = Date.now();
  if (loginFails.size > 1000) {
    for (const [k, v] of loginFails) if (v.resetAt <= now) loginFails.delete(k);
  }
  const entry = loginFails.get(key);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < LOGIN_MAX_FAILS;
}

function recordLoginFail(key: string): void {
  const now = Date.now();
  const entry = loginFails.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFails.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count++;
  }
}

router.post("/login", async (req, res) => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Noto'g'ri ma'lumot" });
  }
  const { username, password } = parsed.data;
  const throttleKey = `${req.ip}:${username.toLowerCase()}`;
  if (!checkLoginLimit(throttleKey)) {
    return res.status(429).json({ error: "Juda ko'p noto'g'ri urinish. 15 daqiqadan keyin urinib ko'ring." });
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.username, username));
  if (!user) {
    recordLoginFail(throttleKey);
    return res.status(401).json({ error: "Login yoki parol noto'g'ri" });
  }
  if (user.status !== "active") {
    return res.status(403).json({ error: "Foydalanuvchi faol emas. Administrator bilan bog'laning." });
  }

  const passwordOk = user.password.startsWith("$2") && (await bcrypt.compare(password, user.password));
  if (!passwordOk) {
    recordLoginFail(throttleKey);
    return res.status(401).json({ error: "Login yoki parol noto'g'ri" });
  }

  loginFails.delete(throttleKey);
  await new Promise<void>((resolve, reject) =>
    req.session.regenerate(err => (err ? reject(err) : resolve())),
  );
  (req.session as { userId?: number }).userId = user.id;

  const permissions = await db.select().from(permissionsTable).where(eq(permissionsTable.role, user.role));
  return res.json({
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      phone: user.phone ?? null,
      status: user.status,
      teacherId: user.teacherId ?? null,
    },
    permissions,
    token: `session_${user.id}`,
  });
});

router.get("/me", async (req, res) => {
  const userId = (req.session as { userId?: number })?.userId;
  if (!userId) return res.status(401).json({ error: "Kirish talab etiladi" });
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) return res.status(404).json({ error: "Foydalanuvchi topilmadi" });
  if (user.status !== "active") return res.status(403).json({ error: "Foydalanuvchi faol emas" });
  const permissions = await db.select().from(permissionsTable).where(eq(permissionsTable.role, user.role));
  return res.json({
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    phone: user.phone ?? null,
    status: user.status,
    teacherId: user.teacherId ?? null,
    permissions,
  });
});

router.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ success: true });
  });
});

export default router;
