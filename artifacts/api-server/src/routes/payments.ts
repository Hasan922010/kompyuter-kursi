import { Router } from "express";
import { db } from "@workspace/db";
import { paymentsTable, studentsTable, coursesTable } from "@workspace/db";
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";
import { CreatePaymentBody, GetPaymentsQueryParams } from "@workspace/api-zod";
import { findActivePeriod, syncPeriods } from "./periods";
import { normalizeDateInput } from "../lib/billing";
import { requireAnyPermission, requirePermission, resolveScopedTeacherId } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router = Router();

router.get(
  "/",
  requireAnyPermission([
    ["tolovlar", "canView"],
    ["oquvchilar", "canView"],
  ]),
  async (req, res) => {
    const query = GetPaymentsQueryParams.safeParse(req.query);
    const page = query.success ? (query.data.page ?? 1) : 1;
    const limit = query.success ? (query.data.limit ?? 20) : 20;
    const studentId = query.success ? query.data.studentId : undefined;
    const startDate = query.success ? query.data.startDate : undefined;
    const endDate = query.success ? query.data.endDate : undefined;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (studentId) conditions.push(eq(paymentsTable.studentId, studentId));
    if (startDate) conditions.push(gte(paymentsTable.date, startDate as unknown as string));
    if (endDate) conditions.push(lte(paymentsTable.date, endDate as unknown as string));
    const scopedTeacherId = resolveScopedTeacherId(req.authUser, undefined);
    if (scopedTeacherId !== undefined) {
      conditions.push(eq(studentsTable.teacherId, scopedTeacherId));
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .where(where);
    const total = countResult.count;

    const payments = await db
      .select({
        id: paymentsTable.id,
        studentId: paymentsTable.studentId,
        studentName: studentsTable.fullName,
        courseName: coursesTable.name,
        shift: studentsTable.shift,
        amount: paymentsTable.amount,
        paymentType: paymentsTable.paymentType,
        date: paymentsTable.date,
        note: paymentsTable.note,
        receiptNumber: paymentsTable.receiptNumber,
        periodStart: paymentsTable.periodStart,
        periodEnd: paymentsTable.periodEnd,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
      .where(where)
      .orderBy(desc(paymentsTable.id))
      .limit(limit)
      .offset(offset);

    const data = payments.map(p => ({
      ...p,
      amount: parseFloat(p.amount as string),
      studentName: p.studentName || "",
      courseName: p.courseName || "",
      shift: p.shift || "",
      paymentType: p.paymentType as "cash" | "card" | "click" | "payme",
    }));

    return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
  },
);

router.post("/", requirePermission("tolovlar", "canCreate"), async (req, res) => {
  const parsed = CreatePaymentBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { studentId, amount, paymentType, date, note, periodStart, periodEnd } = parsed.data;

  const dateStr = normalizeDateInput(date as Date | string);
  const periodStartStr = periodStart ? normalizeDateInput(periodStart as Date | string) : null;
  const periodEndStr = periodEnd ? normalizeDateInput(periodEnd as Date | string) : null;

  await syncPeriods(studentId).catch(err => logger.warn({ err, studentId }, "syncPeriods before payment failed"));
  const periodId = await findActivePeriod(studentId).catch(() => null);

  const payment = await db.transaction(async tx => {
    // Serialize receipt number assignment across concurrent payments
    await tx.execute(sql`SELECT pg_advisory_xact_lock(9001)`);
    const [maxRow] = await tx
      .select({
        maxNum: sql<number>`COALESCE(MAX(CASE WHEN ${paymentsTable.receiptNumber} ~ '^KV-[0-9]+$' THEN CAST(SUBSTRING(${paymentsTable.receiptNumber}, 4) AS INTEGER) END), 0)`,
      })
      .from(paymentsTable);
    const nextNum = (maxRow?.maxNum ?? 0) + 1;
    const receiptNumber = `KV-${String(nextNum).padStart(2, "0")}`;

    const [created] = await tx
      .insert(paymentsTable)
      .values({
        studentId,
        periodId,
        amount: String(amount),
        paymentType,
        date: dateStr,
        note: note ?? null,
        receiptNumber,
        periodStart: periodStartStr,
        periodEnd: periodEndStr,
      })
      .returning();

    await tx
      .update(studentsTable)
      .set({ debt: sql`GREATEST(0, ${studentsTable.debt} - ${amount})` })
      .where(eq(studentsTable.id, studentId));

    return created;
  });

  await syncPeriods(studentId).catch(err => logger.warn({ err, studentId }, "syncPeriods after payment failed"));

  const [full] = await db
    .select({
      id: paymentsTable.id,
      studentId: paymentsTable.studentId,
      studentName: studentsTable.fullName,
      courseName: coursesTable.name,
      shift: studentsTable.shift,
      amount: paymentsTable.amount,
      paymentType: paymentsTable.paymentType,
      date: paymentsTable.date,
      note: paymentsTable.note,
      receiptNumber: paymentsTable.receiptNumber,
      periodStart: paymentsTable.periodStart,
      periodEnd: paymentsTable.periodEnd,
      createdAt: paymentsTable.createdAt,
    })
    .from(paymentsTable)
    .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(paymentsTable.id, payment.id));

  return res.status(201).json({
    ...full,
    amount: parseFloat((full?.amount ?? payment.amount) as string),
    studentName: full?.studentName || "",
    courseName: full?.courseName || "",
    shift: full?.shift || "",
    paymentType: (full?.paymentType ?? payment.paymentType) as "cash" | "card" | "click" | "payme",
  });
});

router.get("/:id", requirePermission("tolovlar", "canView"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const [payment] = await db
    .select({
      id: paymentsTable.id,
      studentId: paymentsTable.studentId,
      studentName: studentsTable.fullName,
      courseName: coursesTable.name,
      shift: studentsTable.shift,
      amount: paymentsTable.amount,
      paymentType: paymentsTable.paymentType,
      date: paymentsTable.date,
      note: paymentsTable.note,
      receiptNumber: paymentsTable.receiptNumber,
      periodStart: paymentsTable.periodStart,
      periodEnd: paymentsTable.periodEnd,
    })
    .from(paymentsTable)
    .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(paymentsTable.id, id));
  if (!payment) return res.status(404).json({ error: "To'lov topilmadi" });
  return res.json({
    ...payment,
    amount: parseFloat(payment.amount as string),
    studentName: payment.studentName || "",
    courseName: payment.courseName || "",
    shift: payment.shift || "",
    paymentType: payment.paymentType as "cash" | "card" | "click" | "payme",
  });
});

router.delete("/:id", requirePermission("tolovlar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const deleted = await db.transaction(async tx => {
    const [payment] = await tx
      .select({ studentId: paymentsTable.studentId, amount: paymentsTable.amount })
      .from(paymentsTable)
      .where(eq(paymentsTable.id, id));
    if (!payment) return null;

    await tx.delete(paymentsTable).where(eq(paymentsTable.id, id));
    await tx
      .update(studentsTable)
      .set({ debt: sql`${studentsTable.debt} + ${parseFloat(payment.amount as string)}` })
      .where(eq(studentsTable.id, payment.studentId));
    return payment;
  });

  if (!deleted) return res.status(404).json({ error: "To'lov topilmadi" });
  await syncPeriods(deleted.studentId).catch(err =>
    logger.warn({ err, studentId: deleted.studentId }, "syncPeriods after payment delete failed"),
  );
  return res.status(204).send();
});

export default router;
