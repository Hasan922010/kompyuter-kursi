import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable, teachersTable } from "@workspace/db";
import { eq, ilike, and, ne, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";

const router = Router();
const VALID_ROLES = new Set(["admin", "operator", "teacher"]);

router.get("/", async (req, res) => {
  const search = req.query.search as string | undefined;
  const role = req.query.role as string | undefined;
  const status = req.query.status as string | undefined;

  const conditions = [];
  if (search) conditions.push(ilike(usersTable.fullName, `%${search}%`));
  if (role) conditions.push(eq(usersTable.role, role));
  if (status) conditions.push(eq(usersTable.status, status));
  const where = conditions.length ? and(...conditions) : undefined;

  const users = await db.select({
    id: usersTable.id,
    username: usersTable.username,
    fullName: usersTable.fullName,
    role: usersTable.role,
    phone: usersTable.phone,
    status: usersTable.status,
    teacherId: usersTable.teacherId,
    createdAt: usersTable.createdAt,
  }).from(usersTable).where(where);

  // attach teacher names
  const teachers = await db.select({ id: teachersTable.id, fullName: teachersTable.fullName }).from(teachersTable);
  const teacherMap = Object.fromEntries(teachers.map(t => [t.id, t.fullName]));

  const data = users.map(u => ({ ...u, teacherName: u.teacherId ? teacherMap[u.teacherId] : null }));
  return res.json({ data, total: data.length });
});

router.post("/", async (req, res) => {
  const { username, password, fullName, role, phone, status, teacherId } = req.body;
  if (!username || !password || !fullName || !role) {
    return res.status(400).json({ error: "Majburiy maydonlar to'ldirilmagan" });
  }
  if (!VALID_ROLES.has(role)) {
    return res.status(400).json({ error: "Noto'g'ri rol" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Parol kamida 6 ta belgidan iborat bo'lsin" });
  }
  const existing = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.username, username));
  if (existing.length > 0) {
    return res.status(409).json({ error: "Bu login allaqachon band" });
  }
  const hashed = await bcrypt.hash(password, 10);
  const [user] = await db.insert(usersTable).values({
    username,
    password: hashed,
    fullName,
    role,
    phone: phone || null,
    status: status || "active",
    teacherId: teacherId ? parseInt(teacherId) : null,
  }).returning({
    id: usersTable.id,
    username: usersTable.username,
    fullName: usersTable.fullName,
    role: usersTable.role,
    phone: usersTable.phone,
    status: usersTable.status,
    teacherId: usersTable.teacherId,
    createdAt: usersTable.createdAt,
  });
  return res.status(201).json(user);
});

router.get("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const [user] = await db.select({
    id: usersTable.id,
    username: usersTable.username,
    fullName: usersTable.fullName,
    role: usersTable.role,
    phone: usersTable.phone,
    status: usersTable.status,
    teacherId: usersTable.teacherId,
    createdAt: usersTable.createdAt,
  }).from(usersTable).where(eq(usersTable.id, id));
  if (!user) return res.status(404).json({ error: "Foydalanuvchi topilmadi" });
  return res.json(user);
});

router.put("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const { username, password, fullName, role, phone, status, teacherId } = req.body;

  if (!fullName || !role) {
    return res.status(400).json({ error: "Majburiy maydonlar to'ldirilmagan" });
  }
  if (!VALID_ROLES.has(role)) {
    return res.status(400).json({ error: "Noto'g'ri rol" });
  }
  if (id === req.authUser?.id && (role !== "admin" || status === "inactive")) {
    return res.status(400).json({ error: "O'zingizning admin huquqingizni yoki holatingizni o'chira olmaysiz" });
  }

  // Check username uniqueness if changed
  if (username) {
    const existing = await db.select({ id: usersTable.id }).from(usersTable)
      .where(and(eq(usersTable.username, username), ne(usersTable.id, id)));
    if (existing.length > 0) {
      return res.status(409).json({ error: "Bu login allaqachon band" });
    }
  }

  const updateData: any = {
    fullName,
    role,
    phone: phone || null,
    status: status || "active",
    teacherId: teacherId ? parseInt(teacherId) : null,
    updatedAt: sql`now()`,
  };
  if (username) updateData.username = username;
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: "Parol kamida 6 ta belgidan iborat bo'lsin" });
    updateData.password = await bcrypt.hash(password, 10);
  }

  const [updated] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, id)).returning({
    id: usersTable.id,
    username: usersTable.username,
    fullName: usersTable.fullName,
    role: usersTable.role,
    phone: usersTable.phone,
    status: usersTable.status,
    teacherId: usersTable.teacherId,
    createdAt: usersTable.createdAt,
  });
  if (!updated) return res.status(404).json({ error: "Foydalanuvchi topilmadi" });
  return res.json(updated);
});

router.patch("/:id/status", async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const { status } = req.body;
  if (!["active", "inactive"].includes(status)) {
    return res.status(400).json({ error: "Noto'g'ri holat" });
  }
  if (id === req.authUser?.id && status === "inactive") {
    return res.status(400).json({ error: "O'zingizni nofaol qila olmaysiz" });
  }
  const [updated] = await db.update(usersTable).set({ status, updatedAt: sql`now()` }).where(eq(usersTable.id, id)).returning();
  if (!updated) return res.status(404).json({ error: "Foydalanuvchi topilmadi" });
  return res.json({ id: updated.id, status: updated.status });
});

router.delete("/:id", async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (id === req.authUser?.id) {
    return res.status(400).json({ error: "O'zingizni o'chira olmaysiz" });
  }
  await db.delete(usersTable).where(eq(usersTable.id, id));
  return res.status(204).send();
});

export default router;
