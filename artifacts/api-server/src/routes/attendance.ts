import { Router } from "express";
import { db } from "@workspace/db";
import { attendanceTable, studentsTable, coursesTable, paymentsTable, studentPeriodsTable } from "@workspace/db";
import { eq, and, sql, inArray, lt } from "drizzle-orm";
import { SaveAttendanceBody, BulkSaveAttendanceBody } from "@workspace/api-zod";
import { findPeriodForDate } from "./periods";

/** Shanba (6) va Yakshanba (0) emasligini tekshiradi */
function isWeekday(dateStr: string): boolean {
  const d = new Date(dateStr + "T00:00:00");
  const day = d.getDay();
  return day !== 0 && day !== 6;
}

/** Oyning Du-Ju kunlarini sanaydi */
function countWeekdaysInMonth(year: number, month: number): number {
  const daysInMonth = new Date(year, month, 0).getDate();
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    if (dt.getDay() !== 0 && dt.getDay() !== 6) count++;
  }
  return count;
}

const router = Router();

router.get("/", async (req, res) => {
  const date = req.query.date as string | undefined;
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const shift = req.query.shift as string | undefined;

  if (!teacherId || !shift || !date) {
    return res.json([]);
  }

  // Get all active students for this teacher + shift who have already started by the given date
  const students = await db
    .select({
      studentId: studentsTable.id,
      studentName: studentsTable.fullName,
      startDate: studentsTable.startDate,
    })
    .from(studentsTable)
    .where(
      and(
        eq(studentsTable.teacherId, Number(teacherId)),
        eq(studentsTable.shift, shift),
        eq(studentsTable.status, "active"),
        sql`${studentsTable.startDate} <= ${date}`,
      )
    );

  if (students.length === 0) {
    return res.json([]);
  }

  // Get existing attendance records for this date + shift
  const existing = await db
    .select()
    .from(attendanceTable)
    .where(
      and(
        eq(attendanceTable.date, date as unknown as string),
        eq(attendanceTable.shift, shift),
      )
    );

  const existingMap = new Map(existing.map(r => [r.studentId, r.status]));

  // Merge: return all students with their status (default "absent")
  return res.json(
    students.map(s => ({
      studentId: s.studentId,
      studentName: s.studentName || "",
      date: date as string,
      shift,
      status: (existingMap.get(s.studentId) || "absent") as "present" | "excused" | "absent",
      startDate: s.startDate,
    }))
  );
});

router.post("/", async (req, res) => {
  const parsed = SaveAttendanceBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const { date, shift, records } = parsed.data;

  const dateStr = (date instanceof Date)
    ? date.toISOString().split("T")[0]
    : String(date);
  if (!isWeekday(dateStr)) {
    return res.status(400).json({ error: "Dam olish kunlari (shanba/yakshanba) uchun davomat saqlab bo'lmaydi" });
  }

  // Barcha o'quvchilarning startDate ni batch olish
  const studentIds = records.map(r => r.studentId);
  const studentStarts = studentIds.length > 0
    ? await db.select({ id: studentsTable.id, startDate: studentsTable.startDate })
        .from(studentsTable)
        .where(inArray(studentsTable.id, studentIds))
    : [];
  const startDateMap = new Map(studentStarts.map(s => [s.id, s.startDate as string]));

  for (const record of records) {
    // O'quvchining boshlash sanasidan oldingi davomatni rad etish
    const studentStart = startDateMap.get(record.studentId);
    if (studentStart && dateStr < studentStart) continue;

    // Shu sana uchun period_id topish
    const periodId = await findPeriodForDate(record.studentId, dateStr).catch(() => null);

    const existing = await db
      .select()
      .from(attendanceTable)
      .where(and(
        eq(attendanceTable.studentId, record.studentId),
        eq(attendanceTable.date, date as unknown as string),
        eq(attendanceTable.shift, shift),
      ));

    if (existing.length > 0) {
      const wasPresentBefore = existing[0].status === "present";
      await db
        .update(attendanceTable)
        .set({ status: record.status, periodId: periodId ?? existing[0].periodId })
        .where(eq(attendanceTable.id, existing[0].id));

      if (!wasPresentBefore && record.status === "present") {
        await db
          .update(studentsTable)
          .set({ attendanceDays: sql`${studentsTable.attendanceDays} + 1` })
          .where(eq(studentsTable.id, record.studentId));
      } else if (wasPresentBefore && record.status !== "present") {
        await db
          .update(studentsTable)
          .set({ attendanceDays: sql`GREATEST(${studentsTable.attendanceDays} - 1, 0)` })
          .where(eq(studentsTable.id, record.studentId));
      }
    } else {
      await db.insert(attendanceTable).values({
        studentId: record.studentId,
        periodId: periodId,
        date: date as unknown as string,
        shift,
        status: record.status,
      });

      if (record.status === "present") {
        await db
          .update(studentsTable)
          .set({ attendanceDays: sql`${studentsTable.attendanceDays} + 1` })
          .where(eq(studentsTable.id, record.studentId));
      }
    }
  }

  return res.json({ success: true });
});

// POST /api/attendance/cleanup-invalid
// O'quvchi boshlash sanasidan oldingi yoki shanba/yakshanba davomatlarni o'chiradi
router.post("/cleanup-invalid", async (req, res) => {
  // Noto'g'ri yozuvlarni topish
  const invalid = await db
    .select({
      id: attendanceTable.id,
      studentId: attendanceTable.studentId,
      status: attendanceTable.status,
    })
    .from(attendanceTable)
    .innerJoin(studentsTable, eq(attendanceTable.studentId, studentsTable.id))
    .where(sql`${attendanceTable.date} < ${studentsTable.startDate} OR EXTRACT(DOW FROM ${attendanceTable.date}::date) IN (0, 6)`);

  if (invalid.length === 0) {
    return res.json({ deleted: 0, message: "Noto'g'ri yozuvlar topilmadi" });
  }

  // Har bir o'quvchi uchun qancha "present" o'chirilishini hisoblash
  const presentByStudent = new Map<number, number>();
  for (const r of invalid) {
    if (r.status === "present") {
      presentByStudent.set(r.studentId, (presentByStudent.get(r.studentId) || 0) + 1);
    }
  }

  // attendanceDays ni kamaytirish
  for (const [studentId, count] of presentByStudent.entries()) {
    await db
      .update(studentsTable)
      .set({ attendanceDays: sql`GREATEST(${studentsTable.attendanceDays} - ${count}, 0)` })
      .where(eq(studentsTable.id, studentId));
  }

  // Noto'g'ri yozuvlarni o'chirish
  const ids = invalid.map(r => r.id);
  await db.delete(attendanceTable).where(inArray(attendanceTable.id, ids));

  return res.json({ deleted: ids.length, affectedStudents: presentByStudent.size });
});

// GET /api/attendance/cleanup-invalid (preview — o'chirmasdan ko'rsatadi)
router.get("/cleanup-invalid", async (req, res) => {
  const rows = await db
    .select({
      studentId: attendanceTable.studentId,
      fullName: studentsTable.fullName,
      startDate: studentsTable.startDate,
      count: sql<number>`count(*)::int`,
      presentCount: sql<number>`count(*) filter (where ${attendanceTable.status} = 'present')::int`,
    })
    .from(attendanceTable)
    .innerJoin(studentsTable, eq(attendanceTable.studentId, studentsTable.id))
    .where(sql`${attendanceTable.date} < ${studentsTable.startDate} OR EXTRACT(DOW FROM ${attendanceTable.date}::date) IN (0, 6)`)
    .groupBy(attendanceTable.studentId, studentsTable.fullName, studentsTable.startDate);

  return res.json({ rows, total: rows.reduce((s, r) => s + r.count, 0) });
});

router.get("/missing-days", async (req, res) => {
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const shift = req.query.shift as string | undefined;
  const month = req.query.month as string | undefined;

  if (!teacherId || !shift || !month) {
    return res.status(400).json({ error: "teacherId, shift va month majburiy" });
  }

  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const students = await db
    .select({ id: studentsTable.id, startDate: studentsTable.startDate, scheduleDays: studentsTable.scheduleDays, weeklyDays: studentsTable.weeklyDays })
    .from(studentsTable)
    .where(
      and(
        eq(studentsTable.teacherId, teacherId),
        eq(studentsTable.shift, shift),
        eq(studentsTable.status, "active"),
      )
    );

  if (students.length === 0) {
    return res.json({ missingDays: [], studentCount: 0, minStartDate: undefined });
  }

  // Find the minimum start date of students in this group
  const minStartDate = students.reduce((min, s) => {
    return s.startDate < min ? s.startDate : min;
  }, students[0].startDate);

  // Build union of all students' scheduled day numbers (1=Mon..5=Fri)
  const scheduledDayNums = new Set<number>();
  for (const s of students) {
    const days = (s.scheduleDays ?? "1,2,3,4,5").split(",").map(Number).filter(n => n >= 1 && n <= 5);
    days.forEach(d => scheduledDayNums.add(d));
  }

  // Start generating days from the later of: month start or group's min start date
  const effectiveStart = minStartDate > monthStart ? minStartDate : monthStart;

  const allDays: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = `${year}-${String(mon).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(year, mon - 1, d);
    // Skip weekends (Shanba=6, Yakshanba=0)
    if (dt.getDay() === 0 || dt.getDay() === 6) continue;
    // Only include days that match the group's schedule (1=Mon..5=Fri matches getDay() 1..5)
    if (!scheduledDayNums.has(dt.getDay())) continue;
    if (dt <= today && dayStr >= effectiveStart) {
      allDays.push(dayStr);
    }
  }

  const studentIds = students.map(s => s.id);

  const existing = await db
    .select({ date: attendanceTable.date })
    .from(attendanceTable)
    .where(
      and(
        inArray(attendanceTable.studentId, studentIds),
        eq(attendanceTable.shift, shift),
        sql`${attendanceTable.date} >= ${monthStart}`,
        sql`${attendanceTable.date} <= ${monthEnd}`,
      )
    );

  const daysWithRecords = new Set(existing.map(r => r.date));
  const missingDays = allDays.filter(d => !daysWithRecords.has(d));

  return res.json({ missingDays, studentCount: students.length, minStartDate });
});

router.get("/monthly-debt", async (req, res) => {
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;
  const shift = req.query.shift as string | undefined;
  const month = req.query.month as string | undefined;

  if (!teacherId || !shift || !month) {
    return res.status(400).json({ error: "teacherId, shift va month majburiy" });
  }

  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  // Oyning hafta ishi kunlari soni (Du-Ju)
  const classDaysInMonth = countWeekdaysInMonth(year, mon);

  // Aktiv o'quvchilar + kurs + opening_balance
  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      weeklyDays: studentsTable.weeklyDays,
      courseId: studentsTable.courseId,
      customMonthlyFee: studentsTable.customMonthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .where(
      and(
        eq(studentsTable.teacherId, teacherId),
        eq(studentsTable.shift, shift),
        eq(studentsTable.status, "active"),
      )
    );

  if (students.length === 0) {
    return res.json({ month, classDaysInMonth, students: [] });
  }

  const studentIds = students.map(s => s.id);

  // Barcha to'lovlar (jami, oy filtrsiz)
  const allPayments = await db
    .select({
      studentId: paymentsTable.studentId,
      total: sql<string>`coalesce(sum(${paymentsTable.amount}), 0)`,
    })
    .from(paymentsTable)
    .where(inArray(paymentsTable.studentId, studentIds))
    .groupBy(paymentsTable.studentId);

  // Barcha kelgan kunlar (jami, oy filtrsiz)
  const allPresent = await db
    .select({
      studentId: attendanceTable.studentId,
      count: sql<number>`count(*)::int`,
    })
    .from(attendanceTable)
    .where(and(
      inArray(attendanceTable.studentId, studentIds),
      eq(attendanceTable.status, "present"),
    ))
    .groupBy(attendanceTable.studentId);

  // Shu OYDA kelgan kunlar (ko'rsatish uchun)
  const monthPresent = await db
    .select({
      studentId: attendanceTable.studentId,
      count: sql<number>`count(*)::int`,
    })
    .from(attendanceTable)
    .where(and(
      inArray(attendanceTable.studentId, studentIds),
      eq(attendanceTable.shift, shift),
      eq(attendanceTable.status, "present"),
      sql`${attendanceTable.date} >= ${monthStart}`,
      sql`${attendanceTable.date} <= ${monthEnd}`,
    ))
    .groupBy(attendanceTable.studentId);

  const totalPaidMap = new Map(allPayments.map(r => [r.studentId, parseFloat(r.total) || 0]));
  const totalPresentMap = new Map(allPresent.map(r => [r.studentId, r.count || 0]));
  const monthPresentMap = new Map(monthPresent.map(r => [r.studentId, r.count || 0]));

  const result = [];

  for (const student of students) {
    // Kursning oylik to'lovi
    const [course] = await db
      .select({ monthlyFee: coursesTable.monthlyFee })
      .from(coursesTable)
      .where(eq(coursesTable.id, student.courseId));
    const courseMonthlyFee = parseFloat(course?.monthlyFee as string || "0");
    const customMonthlyFee = student.customMonthlyFee ? parseFloat(student.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const openingBalance = parseFloat(student.openingBalance as string) || 0;

    const weeklyDays = student.weeklyDays || 5;
    // Kunlik tarif: o'rtacha oy kunlari asosida (students list bilan bir xil formula)
    const avgDaysPerMonth = weeklyDays === 3 ? 12 : 20;
    const dailyRate = monthlyFee > 0 ? monthlyFee / avgDaysPerMonth : 0;

    // Shu oy uchun ko'rsatiladigan kun soni va hisoblangan summa
    const attendedDaysThisMonth = monthPresentMap.get(student.id) || 0;

    // Jami (kumulyativ) balans
    const totalPaid = totalPaidMap.get(student.id) || 0;
    const totalPresentDays = totalPresentMap.get(student.id) || 0;
    const totalOwed = Math.round(totalPresentDays * dailyRate);
    // Balans = boshlang'ich + jami to'lovlar - jami hisoblangan
    const balance = Math.round(openingBalance + totalPaid - totalOwed);

    result.push({
      studentId: student.id,
      studentName: student.fullName,
      weeklyDays,
      monthlyFee,
      openingBalance,
      // Shu oyda kelgan kun (ma'lumot uchun)
      attendedDays: attendedDaysThisMonth,
      // Jami (hamma vaqt) kelgan kun
      totalPresentDays,
      effectiveClassDays: avgDaysPerMonth,
      dailyRate: Math.round(dailyRate),
      totalOwed,
      totalPaid,
      balance,
    });
  }

  return res.json({ month, classDaysInMonth, students: result });
});

router.post("/sync-debt", async (req, res) => {
  const teacherId = req.body.teacherId ? Number(req.body.teacherId) : undefined;
  const shift = req.body.shift as string | undefined;
  const month = req.body.month as string | undefined;

  if (!teacherId || !shift || !month) {
    return res.status(400).json({ error: "teacherId, shift va month majburiy" });
  }

  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
  const classDaysInMonth = countWeekdaysInMonth(year, mon);

  const students = await db
    .select({ id: studentsTable.id, weeklyDays: studentsTable.weeklyDays, courseId: studentsTable.courseId })
    .from(studentsTable)
    .where(and(eq(studentsTable.teacherId, teacherId), eq(studentsTable.shift, shift), eq(studentsTable.status, "active")));

  if (students.length === 0) return res.json({ synced: 0 });

  let synced = 0;
  for (const student of students) {
    const [course] = await db.select({ monthlyFee: coursesTable.monthlyFee }).from(coursesTable).where(eq(coursesTable.id, student.courseId));
    const monthlyFee = parseFloat(course?.monthlyFee as string || "0");
    const weeklyDays = student.weeklyDays || 5;
    const effectiveClassDays = weeklyDays === 3 ? Math.round(classDaysInMonth * 3 / 5) : classDaysInMonth;
    const dailyRate = effectiveClassDays > 0 ? monthlyFee / effectiveClassDays : 0;

    const [attendedResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(attendanceTable)
      .where(and(eq(attendanceTable.studentId, student.id), eq(attendanceTable.shift, shift), eq(attendanceTable.status, "present"), sql`${attendanceTable.date} >= ${monthStart}`, sql`${attendanceTable.date} <= ${monthEnd}`));
    const attendedDays = attendedResult?.count || 0;

    const [paidResult] = await db
      .select({ total: sql<string>`coalesce(sum(amount), 0)` })
      .from(paymentsTable)
      .where(and(eq(paymentsTable.studentId, student.id), sql`${paymentsTable.date} >= ${monthStart}`, sql`${paymentsTable.date} <= ${monthEnd}`));
    const totalPaid = parseFloat(paidResult?.total || "0");

    const totalOwed = Math.round(attendedDays * dailyRate);
    const newDebt = Math.max(0, totalOwed - totalPaid);

    await db.update(studentsTable).set({ debt: String(newDebt) }).where(eq(studentsTable.id, student.id));
    synced++;
  }

  return res.json({ synced, message: `${synced} ta o'quvchining qarzi yangilandi` });
});

router.post("/bulk", async (req, res) => {
  const parsed = BulkSaveAttendanceBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const { teacherId, shift, days, defaultStatus } = parsed.data;

  const students = await db
    .select({ id: studentsTable.id })
    .from(studentsTable)
    .where(
      and(
        eq(studentsTable.teacherId, teacherId),
        eq(studentsTable.shift, shift),
        eq(studentsTable.status, "active"),
      )
    );

  if (students.length === 0) {
    return res.json({ savedDays: 0, savedRecords: 0 });
  }

  let savedRecords = 0;

  for (const day of days) {
    for (const student of students) {
      const existing = await db
        .select()
        .from(attendanceTable)
        .where(
          and(
            eq(attendanceTable.studentId, student.id),
            eq(attendanceTable.date, day),
            eq(attendanceTable.shift, shift),
          )
        );

      if (existing.length === 0) {
        await db.insert(attendanceTable).values({
          studentId: student.id,
          date: day,
          shift,
          status: defaultStatus,
        });

        if (defaultStatus === "present") {
          await db
            .update(studentsTable)
            .set({ attendanceDays: sql`${studentsTable.attendanceDays} + 1` })
            .where(eq(studentsTable.id, student.id));
        }

        savedRecords++;
      }
    }
  }

  return res.json({ savedDays: days.length, savedRecords });
});

// Per-student attendance history
router.get("/student/:id", async (req, res) => {
  const studentId = parseInt(req.params.id);
  if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const limit = req.query.limit ? parseInt(req.query.limit as string) : 200;

  const records = await db
    .select({
      id: attendanceTable.id,
      date: attendanceTable.date,
      shift: attendanceTable.shift,
      status: attendanceTable.status,
    })
    .from(attendanceTable)
    .where(eq(attendanceTable.studentId, studentId))
    .orderBy(sql`${attendanceTable.date} desc`)
    .limit(limit);

  return res.json({ data: records, total: records.length });
});

export default router;
