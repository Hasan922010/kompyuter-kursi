import { Router } from "express";
import { db } from "@workspace/db";
import { teachersTable, studentsTable, usersTable } from "@workspace/db";
import { eq, ilike, sql, and, desc } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { CreateTeacherBody, GetTeachersQueryParams } from "@workspace/api-zod";
import { requirePermission } from "../middlewares/auth";

const router = Router();

router.get("/", async (req, res) => {
  const query = GetTeachersQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const search = query.success ? query.data.search : undefined;
  const status = query.success ? query.data.status : undefined;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (search) conditions.push(ilike(teachersTable.fullName, `%${search}%`));
  if (status) conditions.push(eq(teachersTable.status, status));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(teachersTable)
    .where(where);
  const total = countResult.count;

  const teachers = await db.select().from(teachersTable).where(where).orderBy(desc(teachersTable.id)).limit(limit).offset(offset);

  const studentCounts = await db
    .select({ teacherId: studentsTable.teacherId, count: sql<number>`count(*)::int` })
    .from(studentsTable)
    .groupBy(studentsTable.teacherId);
  const countMap = Object.fromEntries(studentCounts.map(c => [c.teacherId, c.count]));

  const data = teachers.map(t => ({ ...t, studentCount: countMap[t.id] || 0 }));

  return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
});

router.post("/", requirePermission("oqituvchilar", "canCreate"), async (req, res) => {
  const { createLogin, loginUsername, loginPassword, confirmPassword, ...rest } = req.body;
  const parsed = CreateTeacherBody.safeParse(rest);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  let userId: number | null = null;

  if (createLogin && loginUsername && loginPassword) {
    if (loginPassword.length < 6) return res.status(400).json({ error: "Parol kamida 6 ta belgidan iborat bo'lsin" });
    if (loginPassword !== confirmPassword) return res.status(400).json({ error: "Parollar mos kelmaydi" });
    const existing = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.username, loginUsername));
    if (existing.length > 0) return res.status(409).json({ error: "Bu login allaqachon band" });
    const hashed = await bcrypt.hash(loginPassword, 10);
    const [newUser] = await db.insert(usersTable).values({
      username: loginUsername,
      password: hashed,
      fullName: parsed.data.fullName,
      role: "teacher",
      status: "active",
    }).returning();
    userId = newUser.id;
  }

  const [teacher] = await db.insert(teachersTable).values({ ...parsed.data, userId }).returning();
  if (userId) {
    await db.update(usersTable).set({ teacherId: teacher.id }).where(eq(usersTable.id, userId));
  }
  return res.status(201).json({ ...teacher, studentCount: 0 });
});

router.get("/:id", async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const [teacher] = await db.select().from(teachersTable).where(eq(teachersTable.id, id));
  if (!teacher) return res.status(404).json({ error: "O'qituvchi topilmadi" });
  const [cnt] = await db.select({ count: sql<number>`count(*)::int` }).from(studentsTable).where(eq(studentsTable.teacherId, id));
  return res.json({ ...teacher, studentCount: cnt?.count ?? 0 });
});

router.put("/:id", requirePermission("oqituvchilar", "canUpdate"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const { loginUsername, loginPassword, confirmPassword, userStatus, ...rest } = req.body;
  const parsed = CreateTeacherBody.safeParse(rest);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const [existing] = await db.select().from(teachersTable).where(eq(teachersTable.id, id));
  if (!existing) return res.status(404).json({ error: "O'qituvchi topilmadi" });

  // Update linked user if exists
  if (existing.userId) {
    const userUpdate: any = {};
    if (loginUsername) userUpdate.username = loginUsername;
    if (loginPassword) {
      if (loginPassword.length < 6) return res.status(400).json({ error: "Parol kamida 6 ta belgidan iborat bo'lsin" });
      if (confirmPassword && loginPassword !== confirmPassword) return res.status(400).json({ error: "Parollar mos kelmaydi" });
      userUpdate.password = await bcrypt.hash(loginPassword, 10);
    }
    if (userStatus) userUpdate.status = userStatus;
    if (Object.keys(userUpdate).length > 0) {
      await db.update(usersTable).set({ ...userUpdate, updatedAt: sql`now()` }).where(eq(usersTable.id, existing.userId));
    }
  }

  const [updated] = await db.update(teachersTable).set({ ...parsed.data, updatedAt: sql`now()` }).where(eq(teachersTable.id, id)).returning();
  return res.json({ ...updated, studentCount: 0 });
});

router.delete("/:id", requirePermission("oqituvchilar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(studentsTable)
    .where(eq(studentsTable.teacherId, id));

  if (countResult.count > 0) {
    return res.status(409).json({
      error: `Bu o'qituvchiga ${countResult.count} ta o'quvchi bog'liq. Avval ularni boshqa o'qituvchiga o'tkazing.`,
    });
  }

  const [teacher] = await db.select({ userId: teachersTable.userId }).from(teachersTable).where(eq(teachersTable.id, id));
  await db.delete(teachersTable).where(eq(teachersTable.id, id));
  if (teacher?.userId) {
    await db.delete(usersTable).where(eq(usersTable.id, teacher.userId));
  }
  return res.status(204).send();
});

export default router;
