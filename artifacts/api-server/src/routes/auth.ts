import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable, permissionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { LoginBody } from "@workspace/api-zod";

const router = Router();

router.post("/login", async (req, res) => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Noto'g'ri ma'lumot" });
  }
  const { username, password } = parsed.data;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.username, username));
  if (!user) {
    return res.status(401).json({ error: "Login yoki parol noto'g'ri" });
  }
  if (user.status !== "active") {
    return res.status(403).json({ error: "Foydalanuvchi faol emas. Administrator bilan bog'laning." });
  }
  const passwordOk = user.password.startsWith("$2")
    ? await bcrypt.compare(password, user.password)
    : user.password === password;
  if (!passwordOk) {
    return res.status(401).json({ error: "Login yoki parol noto'g'ri" });
  }
  if (!user.password.startsWith("$2")) {
    const hashed = await bcrypt.hash(password, 10);
    await db.update(usersTable).set({ password: hashed }).where(eq(usersTable.id, user.id));
  }
  (req.session as any).userId = user.id;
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
  const userId = (req.session as any)?.userId;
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
    res.json({ success: true });
  });
});

export default router;
