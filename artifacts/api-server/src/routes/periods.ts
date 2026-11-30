import { Router } from "express";
import { db } from "@workspace/db";
import { studentPeriodsTable, studentsTable, coursesTable, attendanceTable, paymentsTable } from "@workspace/db";
import { eq, and, sql, asc } from "drizzle-orm";

const router = Router();

const HOURS_PER_SESSION = 2; // Har bir kelgan kun = 2 soat

function toDateStr(d: Date): string {
  return d.toISOString().split("T")[0];
}

function addMonthsSafe(baseDate: Date, months: number): Date {
  const originalDay = baseDate.getDate();
  const result = new Date(baseDate.getFullYear(), baseDate.getMonth() + months, 1);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

async function getMonthlyFeeForStudent(studentId: number): Promise<number> {
  const [row] = await db
    .select({ customMonthlyFee: studentsTable.customMonthlyFee, courseMonthlyFee: coursesTable.monthlyFee })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.id, studentId));
  if (!row) return 0;
  const custom = row.customMonthlyFee ? parseFloat(row.customMonthlyFee as string) : null;
  const course = parseFloat(row.courseMonthlyFee as string || "0") || 0;
  return custom ?? course;
}

/**
 * Kredit-qarz zanjiri logikasi:
 * required = base + prev_debt - prev_credit  (min 0)
 * debt = max(0, required - paid)
 * credit = max(0, paid - required)
 * Keyingi oy: previous_debt = debt, previous_credit = credit
 */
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

  // Kutilayotgan davrlar ro'yxatini hisoblash
  // MUHIM: joriy oy + KEYINGI OY ham yaratiladi, kredit darhol ko'rinsin
  const expectedPeriods: Array<{ startDate: string; endDate: string; isActive: boolean; isFuture: boolean }> = [];
  const todayStr = toDateStr(today);
  let n = 0;
  while (true) {
    const pStart = addMonthsSafe(start, n);
    const pEnd = addMonthsSafe(start, n + 1);
    const isActive = today >= pStart && today < pEnd;
    const isPast = today >= pEnd;
    const isFuture = toDateStr(pStart) > todayStr;
    expectedPeriods.push({ startDate: toDateStr(pStart), endDate: toDateStr(pEnd), isActive, isFuture });
    // Keyingi oyni ham qo'shib to'xtaymiz: joriy oy yoki uning keyingisindan keyin to'xtash
    if (isFuture) break; // Faqat bitta kelgusi oy
    n++;
    if (n > 120) break;
  }

  // Mavjud davrlar
  const existing = await db
    .select()
    .from(studentPeriodsTable)
    .where(eq(studentPeriodsTable.studentId, studentId));
  const existingByStart = new Map(existing.map(p => [p.startDate, p]));

  // Yangi davrlarni yaratish (faqat mavjud bo'lmaganlarni)
  for (const ep of expectedPeriods) {
    // To'xtatilgan o'quvchi uchun aktiv yoki kelgusi davr yaratmasin
    if (student.status === "stopped" && (ep.isActive || ep.isFuture)) continue;
    if (!existingByStart.has(ep.startDate)) {
      const initStatus = ep.isActive ? "Aktiv" : ep.isFuture ? "Kutilmoqda" : "Yakunlangan";
      await db.insert(studentPeriodsTable).values({
        studentId,
        startDate: ep.startDate,
        endDate: ep.endDate,
        basePaymentAmount: String(baseFee),
        requiredPaymentAmount: String(baseFee),
        status: initStatus,
      });
    }
  }

  // Barcha davrlarni tartib bo'yicha olib, zanjir hisoblash
  const allPeriods = await db
    .select()
    .from(studentPeriodsTable)
    .where(eq(studentPeriodsTable.studentId, studentId))
    .orderBy(asc(studentPeriodsTable.startDate));

  // Har bir davr uchun davomad va to'lovni hisoblash
  let prevDebt = 0;
  let prevCredit = 0;

  for (let i = 0; i < allPeriods.length; i++) {
    const period = allPeriods[i];

    // Davomad hisoblash (parallel so'rovlar)
    const [presentRes, excusedRes, absentRes, paidRes] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` })
        .from(attendanceTable)
        .where(and(
          eq(attendanceTable.studentId, studentId),
          eq(attendanceTable.status, "present"),
          sql`${attendanceTable.date} >= ${period.startDate}`,
          sql`${attendanceTable.date} < ${period.endDate}`,
        )),
      db.select({ count: sql<number>`count(*)::int` })
        .from(attendanceTable)
        .where(and(
          eq(attendanceTable.studentId, studentId),
          eq(attendanceTable.status, "excused"),
          sql`${attendanceTable.date} >= ${period.startDate}`,
          sql`${attendanceTable.date} < ${period.endDate}`,
        )),
      db.select({ count: sql<number>`count(*)::int` })
        .from(attendanceTable)
        .where(and(
          eq(attendanceTable.studentId, studentId),
          eq(attendanceTable.status, "absent"),
          sql`${attendanceTable.date} >= ${period.startDate}`,
          sql`${attendanceTable.date} < ${period.endDate}`,
        )),
      db.select({ total: sql<string>`coalesce(sum(amount), '0')` })
        .from(paymentsTable)
        .where(and(
          eq(paymentsTable.studentId, studentId),
          sql`${paymentsTable.date} >= ${period.startDate}`,
          sql`${paymentsTable.date} < ${period.endDate}`,
        )),
    ]);

    const presentCount = presentRes[0]?.count || 0;
    const excusedCount = excusedRes[0]?.count || 0;
    const absentCount = absentRes[0]?.count || 0;
    const totalSessions = presentCount; // faqat kelgan kunlar hisoblanadi
    const totalHours = totalSessions * HOURS_PER_SESSION;
    const paidAmount = parseFloat(paidRes[0]?.total || "0");

    // Kredit-qarz formulasi
    // surplusCredit: oldingi oyning ortiqcha krediti shu oylik to'lovni ham qoplaganda qolgan ortiqcha
    // Misol: prevCredit=700k, baseFee=500k → required=0, surplusCredit=200k (keyingi oyga o'tadi)
    const required = Math.max(0, baseFee + prevDebt - prevCredit);
    const surplusCredit = Math.max(0, prevCredit - prevDebt - baseFee);
    const debt = Math.max(0, required - paidAmount);
    const credit = Math.max(0, paidAmount - required) + surplusCredit;

    // Davr holati (paymentStatus dan oldin hisoblanadi)
    const epMatch = expectedPeriods.find(ep => ep.startDate === period.startDate);
    let newStatus: string;
    if (epMatch?.isActive && student.status !== "stopped") newStatus = "Aktiv";
    else if (epMatch?.isFuture && student.status !== "stopped") newStatus = "Kutilmoqda";
    else if (epMatch?.isFuture && student.status === "stopped") newStatus = "Bekor qilindi";
    else newStatus = "Yakunlangan";

    // To'lov holati
    let paymentStatus: string;
    if (credit > 0) paymentStatus = "Ortiqcha to'langan";          // ortiqcha to'lagan (o'zi to'lagani yoki kredit)
    else if (debt === 0 && required > 0 && paidAmount >= required) paymentStatus = "To'langan"; // aniq to'lagan
    else if (debt === 0 && required === 0) paymentStatus = "To'langan";                          // hech narsa kerak emas
    else if (paidAmount > 0 && paidAmount < required) paymentStatus = "Qisman to'langan";
    else if (newStatus === "Yakunlangan" && debt > 0) paymentStatus = "Qarzdor";
    else paymentStatus = "To'lanmagan";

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

    // Keyingi davrga qarz/kredit o'tkazish
    prevDebt = debt;
    prevCredit = credit;
  }
}

// Davr uchun period_id topish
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

// Aktiv davrni topish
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

// GET /api/periods/student/:studentId — o'quvchi davrlari ro'yxati
router.get("/student/:studentId", async (req, res) => {
  const studentId = parseInt(req.params.studentId);
  if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });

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

// POST /api/periods/sync/:studentId — davrlarni sinxronlash
router.post("/sync/:studentId", async (req, res) => {
  const studentId = parseInt(req.params.studentId);
  if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await syncPeriods(studentId);
  return res.json({ success: true });
});

export default router;
