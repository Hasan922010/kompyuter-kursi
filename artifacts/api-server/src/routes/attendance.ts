import { Router } from "express";
import { db } from "@workspace/db";
import { attendanceTable, studentsTable, coursesTable, studentPeriodsTable } from "@workspace/db";
import { eq, and, sql, inArray } from "drizzle-orm";
import { SaveAttendanceBody, BulkSaveAttendanceBody } from "@workspace/api-zod";
import { computeStudentBalance, fetchStudentBalances, isWeekday, normalizeDateInput } from "../lib/billing";
import { canAccessStudent, requireAnyPermission, requirePermission, resolveScopedTeacherId } from "../middlewares/auth";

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

router.get("/", requirePermission("davomad", "canView"), async (req, res) => {
  const date = req.query.date as string | undefined;
  const teacherId = resolveScopedTeacherId(
    req.authUser,
    req.query.teacherId ? Number(req.query.teacherId) : undefined,
  );
  const shift = req.query.shift as string | undefined;

  if (!teacherId || !shift || !date) {
    return res.json([]);
  }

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
      ),
    );

  if (students.length === 0) {
    return res.json([]);
  }

  const existing = await db
    .select()
    .from(attendanceTable)
    .where(and(eq(attendanceTable.date, date), eq(attendanceTable.shift, shift)));

  const existingMap = new Map(existing.map(r => [r.studentId, r.status]));

  return res.json(
    students.map(s => ({
      studentId: s.studentId,
      studentName: s.studentName || "",
      date,
      shift,
      status: (existingMap.get(s.studentId) || "absent") as "present" | "excused" | "absent",
      startDate: s.startDate,
    })),
  );
});

router.post("/", requirePermission("davomad", "canCreate"), async (req, res) => {
  const parsed = SaveAttendanceBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const { date, shift, records } = parsed.data;
  const dateStr = normalizeDateInput(date as Date | string);

  if (!isWeekday(dateStr)) {
    return res.status(400).json({ error: "Dam olish kunlari (shanba/yakshanba) uchun davomat saqlab bo'lmaydi" });
  }

  const studentIds = records.map(r => r.studentId);
  const [studentStarts, existingRows, periodRows] = studentIds.length > 0
    ? await Promise.all([
        db
          .select({ id: studentsTable.id, startDate: studentsTable.startDate, teacherId: studentsTable.teacherId })
          .from(studentsTable)
          .where(inArray(studentsTable.id, studentIds)),
        db
          .select()
          .from(attendanceTable)
          .where(
            and(
              inArray(attendanceTable.studentId, studentIds),
              eq(attendanceTable.date, dateStr),
              eq(attendanceTable.shift, shift),
            ),
          ),
        db
          .select({ id: studentPeriodsTable.id, studentId: studentPeriodsTable.studentId })
          .from(studentPeriodsTable)
          .where(
            and(
              inArray(studentPeriodsTable.studentId, studentIds),
              sql`${studentPeriodsTable.startDate} <= ${dateStr}`,
              sql`${studentPeriodsTable.endDate} > ${dateStr}`,
            ),
          ),
      ])
    : [[], [], []];

  const startDateMap = new Map(studentStarts.map(s => [s.id, s.startDate as string]));
  const studentTeacherMap = new Map(studentStarts.map(s => [s.id, s.teacherId]));
  const existingMap = new Map(existingRows.map(r => [r.studentId, r]));
  const periodMap = new Map(periodRows.map(p => [p.studentId, p.id]));
  const scopedTeacherId = resolveScopedTeacherId(req.authUser, undefined);

  for (const record of records) {
    if (scopedTeacherId !== undefined && studentTeacherMap.get(record.studentId) !== scopedTeacherId) continue;
    const studentStart = startDateMap.get(record.studentId);
    if (studentStart && dateStr < studentStart) continue;

    const periodId = periodMap.get(record.studentId) ?? null;
    const existing = existingMap.get(record.studentId);

    if (existing) {
      const wasPresentBefore = existing.status === "present";
      await db
        .update(attendanceTable)
        .set({ status: record.status, periodId: periodId ?? existing.periodId })
        .where(eq(attendanceTable.id, existing.id));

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
        periodId,
        date: dateStr,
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

router.post("/cleanup-invalid", requirePermission("davomad", "canUpdate"), async (_req, res) => {
  const result = await db.transaction(async tx => {
    const invalid = await tx
      .select({
        id: attendanceTable.id,
        studentId: attendanceTable.studentId,
        status: attendanceTable.status,
      })
      .from(attendanceTable)
      .innerJoin(studentsTable, eq(attendanceTable.studentId, studentsTable.id))
      .where(sql`${attendanceTable.date} < ${studentsTable.startDate} OR EXTRACT(DOW FROM ${attendanceTable.date}::date) IN (0, 6)`);

    if (invalid.length === 0) return { deleted: 0, affectedStudents: 0 };

    const presentByStudent = new Map<number, number>();
    for (const r of invalid) {
      if (r.status === "present") {
        presentByStudent.set(r.studentId, (presentByStudent.get(r.studentId) || 0) + 1);
      }
    }

    for (const [studentId, count] of presentByStudent.entries()) {
      await tx
        .update(studentsTable)
        .set({ attendanceDays: sql`GREATEST(${studentsTable.attendanceDays} - ${count}, 0)` })
        .where(eq(studentsTable.id, studentId));
    }

    await tx.delete(attendanceTable).where(inArray(attendanceTable.id, invalid.map(r => r.id)));
    return { deleted: invalid.length, affectedStudents: presentByStudent.size };
  });

  if (result.deleted === 0) {
    return res.json({ deleted: 0, message: "Noto'g'ri yozuvlar topilmadi" });
  }
  return res.json(result);
});

router.get("/cleanup-invalid", requirePermission("davomad", "canUpdate"), async (_req, res) => {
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

router.get("/missing-days", requirePermission("davomad", "canView"), async (req, res) => {
  const teacherId = resolveScopedTeacherId(
    req.authUser,
    req.query.teacherId ? Number(req.query.teacherId) : undefined,
  );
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
    .select({ id: studentsTable.id, startDate: studentsTable.startDate, scheduleDays: studentsTable.scheduleDays })
    .from(studentsTable)
    .where(and(eq(studentsTable.teacherId, teacherId), eq(studentsTable.shift, shift), eq(studentsTable.status, "active")));

  if (students.length === 0) {
    return res.json({ missingDays: [], studentCount: 0, minStartDate: undefined });
  }

  const minStartDate = students.reduce((min, s) => (s.startDate < min ? s.startDate : min), students[0].startDate);

  const scheduledDayNums = new Set<number>();
  for (const s of students) {
    const days = (s.scheduleDays ?? "1,2,3,4,5").split(",").map(Number).filter(n => n >= 1 && n <= 5);
    days.forEach(d => scheduledDayNums.add(d));
  }

  const effectiveStart = minStartDate > monthStart ? minStartDate : monthStart;

  const allDays: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = `${year}-${String(mon).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(year, mon - 1, d);
    if (dt.getDay() === 0 || dt.getDay() === 6) continue;
    if (!scheduledDayNums.has(dt.getDay())) continue;
    if (dt <= today && dayStr >= effectiveStart) {
      allDays.push(dayStr);
    }
  }

  const existing = await db
    .select({ date: attendanceTable.date })
    .from(attendanceTable)
    .where(
      and(
        inArray(attendanceTable.studentId, students.map(s => s.id)),
        eq(attendanceTable.shift, shift),
        sql`${attendanceTable.date} >= ${monthStart}`,
        sql`${attendanceTable.date} <= ${monthEnd}`,
      ),
    );

  const daysWithRecords = new Set(existing.map(r => r.date));
  const missingDays = allDays.filter(d => !daysWithRecords.has(d));

  return res.json({ missingDays, studentCount: students.length, minStartDate });
});

router.get("/monthly-debt", requirePermission("davomad", "canView"), async (req, res) => {
  const teacherId = resolveScopedTeacherId(
    req.authUser,
    req.query.teacherId ? Number(req.query.teacherId) : undefined,
  );
  const shift = req.query.shift as string | undefined;
  const month = req.query.month as string | undefined;

  if (!teacherId || !shift || !month) {
    return res.status(400).json({ error: "teacherId, shift va month majburiy" });
  }

  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
  const classDaysInMonth = countWeekdaysInMonth(year, mon);

  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(and(eq(studentsTable.teacherId, teacherId), eq(studentsTable.shift, shift), eq(studentsTable.status, "active")));

  if (students.length === 0) {
    return res.json({ month, classDaysInMonth, students: [] });
  }

  const studentIds = students.map(s => s.id);
  const [{ paymentMap, presentMap }, monthPresent] = await Promise.all([
    fetchStudentBalances(studentIds),
    db
      .select({
        studentId: attendanceTable.studentId,
        count: sql<number>`count(*)::int`,
      })
      .from(attendanceTable)
      .where(
        and(
          inArray(attendanceTable.studentId, studentIds),
          eq(attendanceTable.shift, shift),
          eq(attendanceTable.status, "present"),
          sql`${attendanceTable.date} >= ${monthStart}`,
          sql`${attendanceTable.date} <= ${monthEnd}`,
        ),
      )
      .groupBy(attendanceTable.studentId),
  ]);

  const monthPresentMap = new Map(monthPresent.map(r => [r.studentId, r.count || 0]));

  const result = students.map(student => {
    const courseMonthlyFee = parseFloat((student.courseMonthlyFee as string) || "0");
    const customMonthlyFee = student.customMonthlyFee ? parseFloat(student.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const openingBalance = parseFloat((student.openingBalance as string) || "0");
    const weeklyDays = student.weeklyDays || 5;
    const totalPaid = paymentMap.get(student.id) || 0;
    const totalPresentDays = presentMap.get(student.id) || 0;
    const { avgDaysPerMonth, dailyRate, totalOwed, balance } = computeStudentBalance({
      monthlyFee,
      weeklyDays,
      openingBalance,
      totalPaid,
      presentDays: totalPresentDays,
    });

    return {
      studentId: student.id,
      studentName: student.fullName,
      weeklyDays,
      monthlyFee,
      openingBalance,
      attendedDays: monthPresentMap.get(student.id) || 0,
      totalPresentDays,
      effectiveClassDays: avgDaysPerMonth,
      dailyRate: Math.round(dailyRate),
      totalOwed,
      totalPaid,
      balance,
    };
  });

  return res.json({ month, classDaysInMonth, students: result });
});

router.post("/sync-debt", requirePermission("davomad", "canUpdate"), async (req, res) => {
  const teacherId = req.body.teacherId ? Number(req.body.teacherId) : undefined;
  const shift = req.body.shift as string | undefined;

  if (!teacherId || !shift) {
    return res.status(400).json({ error: "teacherId va shift majburiy" });
  }

  const students = await db
    .select({
      id: studentsTable.id,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(and(eq(studentsTable.teacherId, teacherId), eq(studentsTable.shift, shift), eq(studentsTable.status, "active")));

  if (students.length === 0) return res.json({ synced: 0 });

  const { paymentMap, presentMap } = await fetchStudentBalances(students.map(s => s.id));

  let synced = 0;
  for (const student of students) {
    const monthlyFee = student.customMonthlyFee
      ? parseFloat(student.customMonthlyFee as string)
      : parseFloat((student.courseMonthlyFee as string) || "0");
    const { netDebt } = computeStudentBalance({
      monthlyFee,
      weeklyDays: student.weeklyDays,
      openingBalance: parseFloat((student.openingBalance as string) || "0"),
      totalPaid: paymentMap.get(student.id) || 0,
      presentDays: presentMap.get(student.id) || 0,
    });

    await db.update(studentsTable).set({ debt: String(netDebt) }).where(eq(studentsTable.id, student.id));
    synced++;
  }

  return res.json({ synced, message: `${synced} ta o'quvchining qarzi yangilandi` });
});

router.post("/bulk", requirePermission("davomad", "canCreate"), async (req, res) => {
  const parsed = BulkSaveAttendanceBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const { teacherId: reqTeacherId, shift, days, defaultStatus } = parsed.data;
  const teacherId = resolveScopedTeacherId(req.authUser, reqTeacherId) ?? reqTeacherId;
  const validDays = days.map(d => normalizeDateInput(d)).filter(isWeekday);
  if (validDays.length === 0) {
    return res.status(400).json({ error: "Dam olish kunlari uchun davomat saqlab bo'lmaydi" });
  }

  const students = await db
    .select({ id: studentsTable.id, startDate: studentsTable.startDate })
    .from(studentsTable)
    .where(and(eq(studentsTable.teacherId, teacherId), eq(studentsTable.shift, shift), eq(studentsTable.status, "active")));

  if (students.length === 0) {
    return res.json({ savedDays: 0, savedRecords: 0 });
  }

  const studentIds = students.map(s => s.id);
  const [existingRows, allPeriods] = await Promise.all([
    db
      .select({ studentId: attendanceTable.studentId, date: attendanceTable.date })
      .from(attendanceTable)
      .where(
        and(
          inArray(attendanceTable.studentId, studentIds),
          inArray(attendanceTable.date, validDays),
          eq(attendanceTable.shift, shift),
        ),
      ),
    db
      .select({
        id: studentPeriodsTable.id,
        studentId: studentPeriodsTable.studentId,
        startDate: studentPeriodsTable.startDate,
        endDate: studentPeriodsTable.endDate,
      })
      .from(studentPeriodsTable)
      .where(inArray(studentPeriodsTable.studentId, studentIds)),
  ]);
  const existingSet = new Set(existingRows.map(r => `${r.studentId}:${r.date}`));
  const periodsByStudent = new Map<number, typeof allPeriods>();
  for (const p of allPeriods) {
    const list = periodsByStudent.get(p.studentId) ?? [];
    list.push(p);
    periodsByStudent.set(p.studentId, list);
  }

  let savedRecords = 0;
  for (const day of validDays) {
    for (const student of students) {
      if (student.startDate && day < student.startDate) continue;
      if (existingSet.has(`${student.id}:${day}`)) continue;

      const periodId =
        periodsByStudent.get(student.id)?.find(p => p.startDate <= day && p.endDate > day)?.id ?? null;
      await db.insert(attendanceTable).values({
        studentId: student.id,
        periodId,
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

  return res.json({ savedDays: validDays.length, savedRecords });
});

router.get(
  "/student/:id",
  requireAnyPermission([
    ["davomad", "canView"],
    ["oquvchilar", "canView"],
  ]),
  async (req, res) => {
    const studentId = parseInt(String(req.params.id));
    if (isNaN(studentId)) return res.status(400).json({ error: "Noto'g'ri ID" });
    if (!(await canAccessStudent(req.authUser, studentId))) {
      return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
    }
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
  },
);

export default router;
