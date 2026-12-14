import { Router } from "express";
import { db } from "@workspace/db";
import { studentPeriodsTable, studentsTable, coursesTable, attendanceTable, paymentsTable } from "@workspace/db";
import { eq, and, sql, asc } from "drizzle-orm";
import { addMonthsSafe, computePeriodChainStep, toDateStr } from "../lib/billing";
import { canAccessStudent, requireAnyPermission, requirePermission } from "../middlewares/auth";

const router = Router();

const HOURS_PER_SESSION = 2; // Har bir kelgan kun = 2 soat

async function getMonthlyFeeForStudent(studentId: number): Promise<number> {
  const [row] = await db
    .select({ customMonthlyFee: studentsTable.customMonthlyFee, courseMonthlyFee: coursesTable.monthlyFee })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.id, studentId));
  if (!row) return 0;
  const custom = row.customMonthlyFee ? parseFloat(row.customMonthlyFee as string) : null;
  const course = parseFloat((row.courseMonthlyFee as string) || "0") || 0;
  return custom ?? course;
}

export async function syncPeriods(studentId: number): Promise<void> {
  const [student] = await db
    .select({ id: studentsTable.id, startDate: studentsTable.startDate, status: studentsTable.status })
    .from(studentsTable)
    .where(eq(studentsTable.id, studentId));
  if (!student) return;

  const baseFee = await getMonthlyFeeForStudent(studentId);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(student.startDate + "T00:00:00");

  const expectedPeriods: Array<{ startDate: string; endDate: string; isActive: boolean; isFuture: boolean }> = [];
  const todayStr = toDateStr(today);
  let n = 0;
  while (true) {
    const pStart = addMonthsSafe(start, n);
    const pEnd = addMonthsSafe(start, n + 1);
    const isActive = today >= pStart && today < pEnd;
    const isFuture = toDateStr(pStart) > todayStr;
    expectedPeriods.push({ startDate: toDateStr(pStart), endDate: toDateStr(pEnd), isActive, isFuture });
    if (isFuture) break;
    n++;
    if (n > 120) break;
  }

  const existing = await db
    .select()
    .from(studentPeriodsTable)
    .where(eq(studentPeriodsTable.studentId, studentId));
  const existingByStart = new Map(existing.map(p => [p.startDate, p]));

  const toInsert = [];
  for (const ep of expectedPeriods) {
    if (student.status === "stopped" && (ep.isActive || ep.isFuture)) continue;
    if (!existingByStart.has(ep.startDate)) {
      const initStatus = ep.isActive ? "Aktiv" : ep.isFuture ? "Kutilmoqda" : "Yakunlangan";
      toInsert.push({
        studentId,
        startDate: ep.startDate,
        endDate: ep.endDate,
        basePaymentAmount: String(baseFee),
        requiredPaymentAmount: String(baseFee),
        status: initStatus,
      });
    }
  }
  if (toInsert.length > 0) {
    await db.insert(studentPeriodsTable).values(toInsert).onConflictDoNothing();
  }

  // Fetch all periods, attendance, and payments for this student once (eliminates N+1)
  const [allPeriods, allAttendance, allPayments] = await Promise.all([
    db
      .select()
      .from(studentPeriodsTable)
      .where(eq(studentPeriodsTable.studentId, studentId))
      .orderBy(asc(studentPeriodsTable.startDate)),
    db
      .select({ date: attendanceTable.date, status: attendanceTable.status })
      .from(attendanceTable)
      .where(eq(attendanceTable.studentId, studentId)),
    db
      .select({ date: paymentsTable.date, amount: paymentsTable.amount })
      .from(paymentsTable)
      .where(and(eq(paymentsTable.studentId, studentId), eq(paymentsTable.status, "active"))),
  ]);

  const expectedByStart = new Map(expectedPeriods.map(ep => [ep.startDate, ep]));
  let prevDebt = 0;
  let prevCredit = 0;

  for (const period of allPeriods) {
    let presentCount = 0;
    let excusedCount = 0;
    let absentCount = 0;
    for (const a of allAttendance) {
      if (a.date >= period.startDate && a.date < period.endDate) {
        if (a.status === "present") presentCount++;
        else if (a.status === "excused") excusedCount++;
        else if (a.status === "absent") absentCount++;
      }
    }

    let paidAmount = 0;
    for (const p of allPayments) {
      if (p.date >= period.startDate && p.date < period.endDate) {
        paidAmount += parseFloat(p.amount as string) || 0;
      }
    }

    const totalSessions = presentCount;
    const totalHours = totalSessions * HOURS_PER_SESSION;

    const epMatch = expectedByStart.get(period.startDate);
    let newStatus: string;
    if (epMatch?.isActive && student.status !== "stopped") newStatus = "Aktiv";
    else if (epMatch?.isFuture && student.status !== "stopped") newStatus = "Kutilmoqda";
    else if (epMatch?.isFuture && student.status === "stopped") newStatus = "Bekor qilindi";
    else newStatus = "Yakunlangan";

    const { required, debt, credit, paymentStatus } = computePeriodChainStep({
      baseFee,
      prevDebt,
      prevCredit,
      paidAmount,
      periodStatus: newStatus,
    });

    const unchanged =
      parseFloat(period.basePaymentAmount as string) === baseFee &&
      parseFloat(period.previousDebtAmount as string) === prevDebt &&
      parseFloat(period.previousCreditAmount as string) === prevCredit &&
      parseFloat(period.requiredPaymentAmount as string) === required &&
      period.attendancePresentCount === presentCount &&
      period.attendanceExcusedCount === excusedCount &&
      period.attendanceAbsentCount === absentCount &&
      period.totalSessions === totalSessions &&
      parseFloat(period.totalHours as string) === totalHours &&
      parseFloat(period.paidAmount as string) === paidAmount &&
      parseFloat(period.debtAmount as string) === debt &&
      parseFloat(period.creditAmount as string) === credit &&
      period.paymentStatus === paymentStatus &&
      period.status === newStatus;

    if (!unchanged) {
      await db
        .update(studentPeriodsTable)
        .set({
          basePaymentAmount: String(baseFee),
          previousDebtAmount: String(prevDebt),
          previousCreditAmount: String(prevCredit),
          requiredPaymentAmount: String(required),
          attendancePresentCount: presentCount,
          attendanceExcusedCount: excusedCount,
          attendanceAbsentCount: absentCount,
          totalSessions,
          totalHours: String(totalHours),
          paidAmount: String(paidAmount),
          debtAmount: String(debt),
          creditAmount: String(credit),
          paymentStatus,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(studentPeriodsTable.id, period.id));
    }

    prevDebt = debt;
    prevCredit = credit;
  }
}

export async function findPeriodForDate(studentId: number, dateStr: string): Promise<number | null> {
  const [period] = await db
    .select({ id: studentPeriodsTable.id })
    .from(studentPeriodsTable)
    .where(and(
      eq(studentPeriodsTable.studentId, studentId),
      sql`${studentPeriodsTable.startDate} <= ${dateStr}`,
      sql`${studentPeriodsTable.endDate} > ${dateStr}`,
    ))
    .limit(1);
  return period?.id ?? null;
}

export async function findActivePeriod(studentId: number): Promise<number | null> {
  const [period] = await db
    .select({ id: studentPeriodsTable.id })
    .from(studentPeriodsTable)
    .where(and(
      eq(studentPeriodsTable.studentId, studentId),
      eq(studentPeriodsTable.status, "Aktiv"),
    ))
    .limit(1);
  return period?.id ?? null;
}

router.get("/student/:studentId", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const studentId = parseInt(String(req.params.studentId));
  if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (!(await canAccessStudent(req.authUser, studentId))) {
    return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
  }

  await syncPeriods(studentId);

  const periods = await db
    .select()
    .from(studentPeriodsTable)
    .where(eq(studentPeriodsTable.studentId, studentId))
    .orderBy(sql`${studentPeriodsTable.startDate} desc`);

  return res.json({
    data: periods.map(p => ({
      ...p,
      basePaymentAmount: parseFloat(p.basePaymentAmount as string),
      previousDebtAmount: parseFloat(p.previousDebtAmount as string),
      previousCreditAmount: parseFloat(p.previousCreditAmount as string),
      requiredPaymentAmount: parseFloat(p.requiredPaymentAmount as string),
      paidAmount: parseFloat(p.paidAmount as string),
      debtAmount: parseFloat(p.debtAmount as string),
      creditAmount: parseFloat(p.creditAmount as string),
      totalHours: parseFloat(p.totalHours as string),
    })),
  });
});

router.post(
  "/sync/:studentId",
  requireAnyPermission([
    ["oquvchilar", "canUpdate"],
    ["tolovlar", "canCreate"],
  ]),
  async (req, res) => {
    const studentId = parseInt(String(req.params.studentId));
    if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });
    await syncPeriods(studentId);
    return res.json({ success: true });
  },
);

export default router;
