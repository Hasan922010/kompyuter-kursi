import { Router } from "express";
import { db } from "@workspace/db";
import { examsTable, studentsTable, coursesTable } from "@workspace/db";
import { eq, ilike, and, sql, desc } from "drizzle-orm";
import { requireAdmin } from "../middlewares/auth";

const router = Router();

router.get("/", async (req, res) => {
  const studentId = req.query.studentId ? Number(req.query.studentId) : undefined;
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const search = req.query.search as string | undefined;

  const conditions = [];
  if (studentId) conditions.push(eq(examsTable.studentId, studentId));
  if (search) conditions.push(ilike(examsTable.title, `%${search}%`));

  let query = db
    .select({
      id: examsTable.id,
      studentId: examsTable.studentId,
      studentName: studentsTable.fullName,
      title: examsTable.title,
      date: examsTable.date,
      maxScore: examsTable.maxScore,
      score: examsTable.score,
      notes: examsTable.notes,
      createdAt: examsTable.createdAt,
    })
    .from(examsTable)
    .leftJoin(studentsTable, eq(examsTable.studentId, studentsTable.id));

  if (teacherId) {
    conditions.push(eq(studentsTable.teacherId, teacherId));
  }

  const where = conditions.length ? and(...conditions) : undefined;
  const rows = await (query as any).where(where).orderBy(desc(examsTable.date));

  return res.json({
    data: rows.map((r: any) => ({
      ...r,
      score: parseFloat(r.score as string),
      maxScore: parseFloat(r.maxScore as string),
      percentage: r.maxScore > 0 ? Math.round(parseFloat(r.score as string) / parseFloat(r.maxScore as string) * 100) : 0,
    })),
    total: rows.length,
  });
});

router.post("/", requireAdmin, async (req, res) => {
  const { studentId, title, date, maxScore, score, notes } = req.body;
  if (!studentId || !title || !date) {
    return res.status(400).json({ error: "O'quvchi, sarlavha va sana majburiy" });
  }
  const [exam] = await db.insert(examsTable).values({
    studentId: Number(studentId),
    title,
    date,
    maxScore: String(maxScore ?? 100),
    score: String(score ?? 0),
    notes: notes || null,
  }).returning();
  return res.status(201).json({ ...exam, score: parseFloat(exam.score as string), maxScore: parseFloat(exam.maxScore as string) });
});

router.put("/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const { studentId, title, date, maxScore, score, notes } = req.body;
  const [updated] = await db.update(examsTable)
    .set({ studentId: Number(studentId), title, date, maxScore: String(maxScore ?? 100), score: String(score ?? 0), notes: notes || null })
    .where(eq(examsTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Imtihon topilmadi" });
  return res.json({ ...updated, score: parseFloat(updated.score as string), maxScore: parseFloat(updated.maxScore as string) });
});

router.delete("/:id", requireAdmin, async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await db.delete(examsTable).where(eq(examsTable.id, id));
  return res.json({ success: true });
});

// Summary stats per student
router.get("/stats", async (req, res) => {
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const where = teacherId ? eq(studentsTable.teacherId, teacherId) : undefined;

  const rows = await db
    .select({
      studentId: studentsTable.id,
      studentName: studentsTable.fullName,
      examCount: sql<number>`count(${examsTable.id})::int`,
      avgPercentage: sql<number>`round(avg(case when ${examsTable.maxScore}::numeric > 0 then (${examsTable.score}::numeric / ${examsTable.maxScore}::numeric) * 100 else 0 end))::int`,
    })
    .from(examsTable)
    .innerJoin(studentsTable, eq(examsTable.studentId, studentsTable.id))
    .where(where)
    .groupBy(studentsTable.id, studentsTable.fullName);

  return res.json({ data: rows });
});

export default router;
