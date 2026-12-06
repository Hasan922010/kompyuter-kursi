import { Router } from "express";
import { db } from "@workspace/db";
import { groupsTable, teachersTable, coursesTable, studentsTable } from "@workspace/db";
import { eq, ilike, and, sql } from "drizzle-orm";
import { requireAdmin } from "../middlewares/auth";

const router = Router();

router.get("/", async (req, res) => {
  const search = req.query.search as string | undefined;
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const status = req.query.status as string | undefined;

  const conditions = [];
  if (search) conditions.push(ilike(groupsTable.name, `%${search}%`));
  if (teacherId) conditions.push(eq(groupsTable.teacherId, teacherId));
  if (status) conditions.push(eq(groupsTable.status, status));
  const where = conditions.length ? and(...conditions) : undefined;

  const groups = await db
    .select({
      id: groupsTable.id,
      name: groupsTable.name,
      teacherId: groupsTable.teacherId,
      teacherName: teachersTable.fullName,
      courseId: groupsTable.courseId,
      courseName: coursesTable.name,
      shift: groupsTable.shift,
      scheduleDays: groupsTable.scheduleDays,
      status: groupsTable.status,
      createdAt: groupsTable.createdAt,
    })
    .from(groupsTable)
    .leftJoin(teachersTable, eq(groupsTable.teacherId, teachersTable.id))
    .leftJoin(coursesTable, eq(groupsTable.courseId, coursesTable.id))
    .where(where);

  const countRows = await db
    .select({
      teacherId: studentsTable.teacherId,
      shift: studentsTable.shift,
      count: sql<number>`count(*)::int`,
    })
    .from(studentsTable)
    .where(eq(studentsTable.status, "active"))
    .groupBy(studentsTable.teacherId, studentsTable.shift);

  const countMap = new Map(countRows.map(r => [`${r.teacherId}:${r.shift}`, r.count]));

  return res.json({
    data: groups.map(g => ({ ...g, studentCount: countMap.get(`${g.teacherId}:${g.shift}`) ?? 0 })),
    total: groups.length,
  });
});

router.post("/", requireAdmin, async (req, res) => {
  const { name, teacherId, courseId, shift, scheduleDays, status } = req.body;
  if (!name || !teacherId || !courseId || !shift) {
    return res.status(400).json({ error: "Nomi, o'qituvchi, kurs va smena majburiy" });
  }
  const [group] = await db.insert(groupsTable).values({
    name,
    teacherId: Number(teacherId),
    courseId: Number(courseId),
    shift,
    scheduleDays: scheduleDays || "1,2,3,4,5",
    status: status || "active",
  }).returning();
  return res.status(201).json(group);
});

router.get("/:id", async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const [group] = await db
    .select({
      id: groupsTable.id,
      name: groupsTable.name,
      teacherId: groupsTable.teacherId,
      teacherName: teachersTable.fullName,
      courseId: groupsTable.courseId,
      courseName: coursesTable.name,
      shift: groupsTable.shift,
      scheduleDays: groupsTable.scheduleDays,
      status: groupsTable.status,
      createdAt: groupsTable.createdAt,
    })
    .from(groupsTable)
    .leftJoin(teachersTable, eq(groupsTable.teacherId, teachersTable.id))
    .leftJoin(coursesTable, eq(groupsTable.courseId, coursesTable.id))
    .where(eq(groupsTable.id, id));
  if (!group) return res.status(404).json({ error: "Guruh topilmadi" });
  return res.json(group);
});

router.put("/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const { name, teacherId, courseId, shift, scheduleDays, status } = req.body;
  if (!name || !teacherId || !courseId || !shift) {
    return res.status(400).json({ error: "Nomi, o'qituvchi, kurs va smena majburiy" });
  }
  const [updated] = await db.update(groupsTable)
    .set({ name, teacherId: Number(teacherId), courseId: Number(courseId), shift, scheduleDays: scheduleDays || "1,2,3,4,5", status: status || "active" })
    .where(eq(groupsTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Guruh topilmadi" });
  return res.json(updated);
});

router.delete("/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await db.delete(groupsTable).where(eq(groupsTable.id, id));
  return res.json({ success: true });
});

export default router;
