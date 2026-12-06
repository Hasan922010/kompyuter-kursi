import { Router } from "express";
import { db } from "@workspace/db";
import { coursesTable, teachersTable, studentsTable } from "@workspace/db";
import { eq, ilike, sql, desc } from "drizzle-orm";
import { CreateCourseBody, GetCoursesQueryParams } from "@workspace/api-zod";
import { requirePermission } from "../middlewares/auth";

const router = Router();

router.get("/", async (req, res) => {
  const query = GetCoursesQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const search = query.success ? query.data.search : undefined;
  const offset = (page - 1) * limit;

  const where = search ? ilike(coursesTable.name, `%${search}%`) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(coursesTable)
    .where(where);
  const total = countResult.count;

  const courses = await db
    .select({
      id: coursesTable.id,
      name: coursesTable.name,
      duration: coursesTable.duration,
      monthlyFee: coursesTable.monthlyFee,
      teacherId: coursesTable.teacherId,
      teacherName: teachersTable.fullName,
      shift: coursesTable.shift,
      note: coursesTable.note,
    })
    .from(coursesTable)
    .leftJoin(teachersTable, eq(coursesTable.teacherId, teachersTable.id))
    .where(where)
    .orderBy(desc(coursesTable.id))
    .limit(limit)
    .offset(offset);

  const studentCounts = await db
    .select({ courseId: studentsTable.courseId, count: sql<number>`count(*)::int` })
    .from(studentsTable)
    .groupBy(studentsTable.courseId);

  const countMap = Object.fromEntries(studentCounts.map(c => [c.courseId, c.count]));

  const data = courses.map(c => ({
    ...c,
    monthlyFee: parseFloat(c.monthlyFee as string),
    studentCount: countMap[c.id] || 0,
  }));

  return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
});

router.post("/", requirePermission("kurslar", "canCreate"), async (req, res) => {
  const parsed = CreateCourseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, duration, monthlyFee, teacherId, shift, note } = parsed.data;
  const [course] = await db
    .insert(coursesTable)
    .values({ name, duration, monthlyFee: String(monthlyFee), teacherId: teacherId ?? null, shift, note: note ?? null })
    .returning();
  return res.status(201).json({ ...course, monthlyFee: parseFloat(course.monthlyFee as string) });
});

router.get("/:id", async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const [course] = await db
    .select({
      id: coursesTable.id,
      name: coursesTable.name,
      duration: coursesTable.duration,
      monthlyFee: coursesTable.monthlyFee,
      teacherId: coursesTable.teacherId,
      teacherName: teachersTable.fullName,
      shift: coursesTable.shift,
      note: coursesTable.note,
    })
    .from(coursesTable)
    .leftJoin(teachersTable, eq(coursesTable.teacherId, teachersTable.id))
    .where(eq(coursesTable.id, id));
  if (!course) return res.status(404).json({ error: "Kurs topilmadi" });
  const [cnt] = await db.select({ count: sql<number>`count(*)::int` }).from(studentsTable).where(eq(studentsTable.courseId, id));
  return res.json({ ...course, monthlyFee: parseFloat(course.monthlyFee as string), studentCount: cnt?.count ?? 0 });
});

router.put("/:id", requirePermission("kurslar", "canUpdate"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const parsed = CreateCourseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, duration, monthlyFee, teacherId, shift, note } = parsed.data;
  const [updated] = await db
    .update(coursesTable)
    .set({ name, duration, monthlyFee: String(monthlyFee), teacherId: teacherId ?? null, shift, note: note ?? null })
    .where(eq(coursesTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Kurs topilmadi" });
  return res.json({ ...updated, monthlyFee: parseFloat(updated.monthlyFee as string), studentCount: 0 });
});

router.delete("/:id", requirePermission("kurslar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [stuCount] = await db.select({ count: sql<number>`count(*)::int` }).from(studentsTable).where(eq(studentsTable.courseId, id));
  if (stuCount.count > 0) {
    return res.status(409).json({ error: `Bu kursda ${stuCount.count} ta o'quvchi bor. Avval ularni boshqa kursga o'tkazing.` });
  }

  await db.delete(coursesTable).where(eq(coursesTable.id, id));
  return res.status(204).send();
});

export default router;
