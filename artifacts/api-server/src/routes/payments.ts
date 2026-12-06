import { Router } from "express";
import { db } from "@workspace/db";
import { paymentsTable, studentsTable, coursesTable, settingsTable } from "@workspace/db";
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";
import { CreatePaymentBody, GetPaymentsQueryParams } from "@workspace/api-zod";
import { findActivePeriod, syncPeriods } from "./periods";
import { isPeriodLocked, normalizeDateInput } from "../lib/billing";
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
    const includeCancelled = req.query.includeCancelled === "true";
    const offset = (page - 1) * limit;

    const conditions = [];
    if (!includeCancelled) conditions.push(eq(paymentsTable.status, "active"));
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
        fiscalReceiptNumber: paymentsTable.fiscalReceiptNumber,
        periodStart: paymentsTable.periodStart,
        periodEnd: paymentsTable.periodEnd,
        status: paymentsTable.status,
        createdBy: paymentsTable.createdBy,
        cancelledAt: paymentsTable.cancelledAt,
        cancelledBy: paymentsTable.cancelledBy,
        cancelReason: paymentsTable.cancelReason,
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

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "To'lov summasi 0 dan katta bo'lishi kerak" });
  }

  const fiscalReceiptNumber =
    typeof req.body.fiscalReceiptNumber === "string" && req.body.fiscalReceiptNumber.trim()
      ? req.body.fiscalReceiptNumber.trim().slice(0, 100)
      : null;

  const dateStr = normalizeDateInput(date as Date | string);
  const periodStartStr = periodStart ? normalizeDateInput(periodStart as Date | string) : null;
  const periodEndStr = periodEnd ? normalizeDateInput(periodEnd as Date | string) : null;

  await syncPeriods(studentId).catch(err => logger.warn({ err, studentId }, "syncPeriods before payment failed"));
  const periodId = await findActivePeriod(studentId).catch(() => null);

  const payment = await db.transaction(async tx => {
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
        fiscalReceiptNumber,
        periodStart: periodStartStr,
        periodEnd: periodEndStr,
        status: "active",
        createdBy: req.authUser?.username ?? null,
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
      fiscalReceiptNumber: paymentsTable.fiscalReceiptNumber,
      periodStart: paymentsTable.periodStart,
      periodEnd: paymentsTable.periodEnd,
      status: paymentsTable.status,
      createdBy: paymentsTable.createdBy,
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
      fiscalReceiptNumber: paymentsTable.fiscalReceiptNumber,
      periodStart: paymentsTable.periodStart,
      periodEnd: paymentsTable.periodEnd,
      status: paymentsTable.status,
      createdBy: paymentsTable.createdBy,
      cancelledAt: paymentsTable.cancelledAt,
      cancelledBy: paymentsTable.cancelledBy,
      cancelReason: paymentsTable.cancelReason,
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

// Soft-cancel payment to preserve receipt sequence and accounting audit trail
router.delete("/:id", requirePermission("tolovlar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [settings] = await db.select({ lockDays: settingsTable.accountingLockDays }).from(settingsTable).limit(1);
  const lockDays = settings?.lockDays ?? 30;
  const cancelReason =
    typeof req.body?.reason === "string" && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 500)
      : "Bekor qilindi";

  const result = await db.transaction(async tx => {
    const [payment] = await tx
      .select({
        studentId: paymentsTable.studentId,
        amount: paymentsTable.amount,
        date: paymentsTable.date,
        status: paymentsTable.status,
      })
      .from(paymentsTable)
      .where(eq(paymentsTable.id, id));
    if (!payment) return { kind: "not_found" as const };
    if (payment.status === "cancelled") return { kind: "already_cancelled" as const };
    if (isPeriodLocked(payment.date, lockDays)) return { kind: "locked" as const };

    await tx
      .update(paymentsTable)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledBy: req.authUser?.username ?? null,
        cancelReason,
      })
      .where(eq(paymentsTable.id, id));

    await tx
      .update(studentsTable)
      .set({ debt: sql`${studentsTable.debt} + ${parseFloat(payment.amount as string)}` })
      .where(eq(studentsTable.id, payment.studentId));
    return { kind: "ok" as const, studentId: payment.studentId };
  });

  if (result.kind === "not_found") return res.status(404).json({ error: "To'lov topilmadi" });
  if (result.kind === "already_cancelled") return res.status(409).json({ error: "To'lov allaqachon bekor qilingan" });
  if (result.kind === "locked") {
    return res.status(403).json({ error: `Yopilgan davrdagi (${lockDays} kundan eski) to'lovni bekor qilib bo'lmaydi` });
  }

  await syncPeriods(result.studentId).catch(err =>
    logger.warn({ err, studentId: result.studentId }, "syncPeriods after payment cancel failed"),
  );
  return res.status(204).send();
});

export default router;
