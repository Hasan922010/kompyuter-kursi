import { Router } from "express";
import { db } from "@workspace/db";
import {
  studentsTable,
  coursesTable,
  teachersTable,
  paymentsTable,
  attendanceTable,
  certificatesTable,
  examsTable,
  studentHistoryTable,
} from "@workspace/db";
import { eq, ilike, sql, and, or, desc } from "drizzle-orm";
import { CreateStudentBody, GetStudentsQueryParams } from "@workspace/api-zod";
import { syncPeriods } from "./periods";
import {
  addMonthsSafe,
  calcAge,
  computeStudentBalance,
  fetchStudentBalances,
  normalizeDateInput,
  toDateStr,
} from "../lib/billing";
import { canAccessStudent, requirePermission, resolveScopedTeacherId } from "../middlewares/auth";

const router = Router();

function getPaymentPeriod(startDateStr: string, today: Date = new Date()) {
  const start = new Date(startDateStr + "T00:00:00");
  let n = 0;
  while (true) {
    const periodEnd = addMonthsSafe(start, n + 1);
    if (today < periodEnd) break;
    n++;
    if (n > 120) break;
  }
  const periodStart = addMonthsSafe(start, n);
  const periodEnd = addMonthsSafe(start, n + 1);
  return {
    periodNumber: n + 1,
    periodStart: toDateStr(periodStart),
    periodEnd: toDateStr(periodEnd),
    nextPaymentDate: toDateStr(periodEnd),
  };
}

router.get("/", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const query = GetStudentsQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const search = query.success ? query.data.search : undefined;
  const status = query.success ? query.data.status : undefined;
  const courseId = query.success ? query.data.courseId : undefined;
  const teacherId = resolveScopedTeacherId(
    req.authUser,
    query.success ? query.data.teacherId : undefined,
  );
  const offset = (page - 1) * limit;

  const conditions = [];
  if (search) conditions.push(or(ilike(studentsTable.fullName, `%${search}%`), ilike(studentsTable.phone, `%${search}%`))!);
  if (status) conditions.push(eq(studentsTable.status, status));
  if (courseId) conditions.push(eq(studentsTable.courseId, courseId));
  if (teacherId) conditions.push(eq(studentsTable.teacherId, teacherId));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(studentsTable)
    .where(where);
  const total = countResult.count;

  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      birthDate: studentsTable.birthDate,
      phone: studentsTable.phone,
      extraPhone: studentsTable.extraPhone,
      startDate: studentsTable.startDate,
      courseId: studentsTable.courseId,
      courseName: coursesTable.name,
      courseMonthlyFee: coursesTable.monthlyFee,
      teacherId: studentsTable.teacherId,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      status: studentsTable.status,
      debt: studentsTable.debt,
      attendanceDays: studentsTable.attendanceDays,
      weeklyDays: studentsTable.weeklyDays,
      scheduleDays: studentsTable.scheduleDays,
      documentUrl: studentsTable.documentUrl,
      customMonthlyFee: studentsTable.customMonthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(where)
    .orderBy(desc(studentsTable.id))
    .limit(limit)
    .offset(offset);

  const { paymentMap, presentMap } = await fetchStudentBalances(students.map(s => s.id));

  const data = students.map(s => {
    const courseMonthlyFee = parseFloat(s.courseMonthlyFee as string) || 0;
    const customMonthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const weeklyDays = s.weeklyDays ?? 5;
    const openingBalance = parseFloat(s.openingBalance as string) || 0;
    const totalPaid = paymentMap.get(s.id) ?? 0;
    const presentDays = presentMap.get(s.id) ?? 0;
    const { dailyRate, balance, netDebt, netCredit } = computeStudentBalance({
      monthlyFee,
      weeklyDays,
      openingBalance,
      totalPaid,
      presentDays,
    });

    return {
      ...s,
      age: calcAge(s.birthDate),
      debt: netDebt,
      netDebt,
      netCredit,
      balance,
      totalPaid,
      presentDays,
      dailyRate,
      weeklyDays,
      openingBalance,
      scheduleDays: s.scheduleDays ?? "1,2,3,4,5",
      courseName: s.courseName || "",
      teacherName: s.teacherName || "",
      courseMonthlyFee,
      customMonthlyFee,
      monthlyFee,
    };
  });

  return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
});

router.post("/", requirePermission("oquvchilar", "canCreate"), async (req, res) => {
  const parsed = CreateStudentBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { fullName, birthDate, phone, extraPhone, startDate, courseId, teacherId, shift, status, weeklyDays, customMonthlyFee } = parsed.data;
  const scheduleDays = (req.body.scheduleDays as string) || (weeklyDays === 3 ? "1,3,5" : "1,2,3,4,5");
  const openingBalance = typeof req.body.openingBalance === "number" ? req.body.openingBalance : 0;

  const [course] = await db.select({ monthlyFee: coursesTable.monthlyFee }).from(coursesTable).where(eq(coursesTable.id, courseId));
  const effectiveFee = customMonthlyFee ?? (course ? parseFloat(course.monthlyFee as string) : 0);
  const initialDebt = String(effectiveFee);

  const [student] = await db
    .insert(studentsTable)
    .values({
      fullName,
      birthDate: normalizeDateInput(birthDate as Date | string),
      phone,
      extraPhone: extraPhone ?? null,
      startDate: normalizeDateInput(startDate as Date | string),
      courseId,
      teacherId,
      shift,
      status,
      weeklyDays: weeklyDays ?? 5,
      scheduleDays,
      debt: initialDebt,
      customMonthlyFee: customMonthlyFee != null ? String(customMonthlyFee) : null,
      openingBalance: String(openingBalance),
    })
    .returning();

  const courseMonthlyFee = course ? parseFloat(course.monthlyFee as string) : 0;
  const customFee = student.customMonthlyFee ? parseFloat(student.customMonthlyFee as string) : null;

  try {
    await syncPeriods(student.id);
  } catch (_) {
    // Non-blocking initial period creation
  }

  return res.status(201).json({
    ...student,
    age: calcAge(student.birthDate),
    debt: parseFloat(student.debt as string),
    weeklyDays: student.weeklyDays ?? 5,
    scheduleDays: student.scheduleDays ?? "1,2,3,4,5",
    courseName: "",
    teacherName: "",
    courseMonthlyFee,
    customMonthlyFee: customFee,
    monthlyFee: customFee ?? courseMonthlyFee,
  });
});

// /:id/payment-info must come before /:id
router.get("/:id/payment-info", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (!(await canAccessStudent(req.authUser, id))) {
    return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
  }

  const [row] = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      startDate: studentsTable.startDate,
      weeklyDays: studentsTable.weeklyDays,
      openingBalance: studentsTable.openingBalance,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.id, id));

  if (!row) return res.status(404).json({ error: "O'quvchi topilmadi" });

  const courseMonthlyFee = parseFloat(row.courseMonthlyFee as string) || 0;
  const customMonthlyFee = row.customMonthlyFee ? parseFloat(row.customMonthlyFee as string) : null;
  const monthlyFee = customMonthlyFee ?? courseMonthlyFee;

  const today = new Date();
  const period = getPaymentPeriod(row.startDate, today);

  const [paidRows, { paymentMap, presentMap }] = await Promise.all([
    db
      .select({ amount: paymentsTable.amount })
      .from(paymentsTable)
      .where(
        and(
          eq(paymentsTable.studentId, id),
          eq(paymentsTable.status, "active"),
          sql`${paymentsTable.date} >= ${period.periodStart}`,
          sql`${paymentsTable.date} < ${period.periodEnd}`,
        ),
      ),
    fetchStudentBalances([id]),
  ]);

  const totalPaidCurrentPeriod = paidRows.reduce((s, p) => s + parseFloat(p.amount as string), 0);
  const totalPaid = paymentMap.get(id) ?? 0;
  const { netDebt: debt } = computeStudentBalance({
    monthlyFee,
    weeklyDays: row.weeklyDays,
    openingBalance: parseFloat((row.openingBalance as string) || "0"),
    totalPaid,
    presentDays: presentMap.get(id) ?? 0,
  });

  let paymentStatus: "paid" | "partial" | "unpaid" | "overdue";
  const todayStr = toDateStr(today);
  const isPastDue = todayStr > period.periodEnd;
  if (totalPaidCurrentPeriod >= monthlyFee) {
    paymentStatus = "paid";
  } else if (totalPaidCurrentPeriod > 0) {
    paymentStatus = isPastDue ? "overdue" : "partial";
  } else {
    paymentStatus = isPastDue ? "overdue" : "unpaid";
  }

  return res.json({
    studentId: id,
    fullName: row.fullName,
    startDate: row.startDate,
    monthlyFee,
    customMonthlyFee,
    courseMonthlyFee,
    currentPeriodStart: period.periodStart,
    currentPeriodEnd: period.periodEnd,
    periodNumber: period.periodNumber,
    nextPaymentDate: period.nextPaymentDate,
    totalPaid,
    totalOwed: monthlyFee,
    debt,
    paymentStatus,
  });
});

router.get("/:id/monthly-history", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (!(await canAccessStudent(req.authUser, id))) {
    return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
  }

  const [student] = await db
    .select({
      id: studentsTable.id,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
      startDate: studentsTable.startDate,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.id, id));
  if (!student) return res.status(404).json({ error: "O'quvchi topilmadi" });

  const courseMonthlyFee = parseFloat(student.courseMonthlyFee as string) || 0;
  const customMonthlyFee = student.customMonthlyFee ? parseFloat(student.customMonthlyFee as string) : null;
  const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
  const openingBalance = parseFloat(student.openingBalance as string) || 0;
  const { dailyRate } = computeStudentBalance({
    monthlyFee,
    weeklyDays: student.weeklyDays,
    openingBalance,
    totalPaid: 0,
    presentDays: 0,
  });

  const [attByMonth, payByMonth] = await Promise.all([
    db
      .select({
        month: sql<string>`to_char(date_trunc('month', ${attendanceTable.date}::date), 'YYYY-MM')`,
        presentDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'present')::int`,
        absentDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'absent')::int`,
        excusedDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'excused')::int`,
      })
      .from(attendanceTable)
      .where(eq(attendanceTable.studentId, id))
      .groupBy(sql`date_trunc('month', ${attendanceTable.date}::date)`)
      .orderBy(sql`date_trunc('month', ${attendanceTable.date}::date)`),
    db
      .select({
        month: sql<string>`to_char(date_trunc('month', ${paymentsTable.date}::date), 'YYYY-MM')`,
        paidAmount: sql<string>`coalesce(sum(${paymentsTable.amount}), 0)`,
      })
      .from(paymentsTable)
      .where(and(eq(paymentsTable.studentId, id), eq(paymentsTable.status, "active")))
      .groupBy(sql`date_trunc('month', ${paymentsTable.date}::date)`)
      .orderBy(sql`date_trunc('month', ${paymentsTable.date}::date)`),
  ]);

  const sortedMonths = Array.from(
    new Set([...attByMonth.map(r => r.month), ...payByMonth.map(r => r.month)]),
  ).sort();

  const attMap = new Map(attByMonth.map(r => [r.month, r]));
  const payMap = new Map(payByMonth.map(r => [r.month, parseFloat(r.paidAmount) || 0]));

  let cumulativePaid = 0;
  let cumulativePresent = 0;

  const months = sortedMonths.map(month => {
    const att = attMap.get(month);
    const presentDays = att?.presentDays || 0;
    const absentDays = att?.absentDays || 0;
    const excusedDays = att?.excusedDays || 0;
    const monthPaid = payMap.get(month) || 0;

    cumulativePaid += monthPaid;
    cumulativePresent += presentDays;

    const owedThisMonth = Math.round(presentDays * dailyRate);
    const cumulativeOwed = Math.round(cumulativePresent * dailyRate);
    const cumulativeBalance = Math.round(openingBalance + cumulativePaid - cumulativeOwed);

    return {
      month,
      presentDays,
      absentDays,
      excusedDays,
      monthPaid,
      owedThisMonth,
      cumulativePaid,
      cumulativePresent,
      cumulativeOwed,
      cumulativeBalance,
    };
  });

  return res.json({ months, dailyRate: Math.round(dailyRate), monthlyFee, openingBalance });
});

router.get("/:id", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (!(await canAccessStudent(req.authUser, id))) {
    return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
  }
  const [student] = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      birthDate: studentsTable.birthDate,
      phone: studentsTable.phone,
      extraPhone: studentsTable.extraPhone,
      startDate: studentsTable.startDate,
      courseId: studentsTable.courseId,
      courseName: coursesTable.name,
      courseMonthlyFee: coursesTable.monthlyFee,
      teacherId: studentsTable.teacherId,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      status: studentsTable.status,
      debt: studentsTable.debt,
      attendanceDays: studentsTable.attendanceDays,
      weeklyDays: studentsTable.weeklyDays,
      scheduleDays: studentsTable.scheduleDays,
      documentUrl: studentsTable.documentUrl,
      customMonthlyFee: studentsTable.customMonthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(eq(studentsTable.id, id));
  if (!student) return res.status(404).json({ error: "O'quvchi topilmadi" });

  const courseMonthlyFee = parseFloat(student.courseMonthlyFee as string) || 0;
  const customMonthlyFee = student.customMonthlyFee ? parseFloat(student.customMonthlyFee as string) : null;
  const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
  const { paymentMap, presentMap } = await fetchStudentBalances([id]);
  const { netDebt } = computeStudentBalance({
    monthlyFee,
    weeklyDays: student.weeklyDays,
    openingBalance: parseFloat((student.openingBalance as string) || "0"),
    totalPaid: paymentMap.get(id) ?? 0,
    presentDays: presentMap.get(id) ?? 0,
  });

  return res.json({
    ...student,
    age: calcAge(student.birthDate),
    debt: netDebt,
    weeklyDays: student.weeklyDays ?? 5,
    scheduleDays: student.scheduleDays ?? "1,2,3,4,5",
    courseName: student.courseName || "",
    teacherName: student.teacherName || "",
    courseMonthlyFee,
    customMonthlyFee,
    monthlyFee,
  });
});

router.put("/:id", requirePermission("oquvchilar", "canUpdate"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const parsed = CreateStudentBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { fullName, birthDate, phone, extraPhone, startDate, courseId, teacherId, shift, status, weeklyDays, customMonthlyFee } = parsed.data;
  const scheduleDays = (req.body.scheduleDays as string) || (weeklyDays === 3 ? "1,3,5" : "1,2,3,4,5");
  const openingBalance = typeof req.body.openingBalance === "number" ? req.body.openingBalance : undefined;

  const [existing] = await db
    .select({
      id: studentsTable.id,
      courseId: studentsTable.courseId,
      courseName: coursesTable.name,
      teacherId: studentsTable.teacherId,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      status: studentsTable.status,
      weeklyDays: studentsTable.weeklyDays,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(eq(studentsTable.id, id));
  if (!existing) return res.status(404).json({ error: "O'quvchi topilmadi" });

  const changedBy = req.authUser?.username ?? "admin";

  const [updated] = await db
    .update(studentsTable)
    .set({
      fullName,
      birthDate: normalizeDateInput(birthDate as Date | string),
      phone,
      extraPhone: extraPhone ?? null,
      startDate: normalizeDateInput(startDate as Date | string),
      courseId,
      teacherId,
      shift,
      status,
      weeklyDays: weeklyDays ?? 5,
      scheduleDays,
      customMonthlyFee: customMonthlyFee != null ? String(customMonthlyFee) : null,
      ...(openingBalance !== undefined ? { openingBalance: String(openingBalance) } : {}),
    })
    .where(eq(studentsTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "O'quvchi topilmadi" });

  const historyEntries: { studentId: number; field: string; oldValue: string | null; newValue: string | null; changedBy: string }[] = [];

  if (existing.courseId !== courseId) {
    const [newCourse] = await db.select({ name: coursesTable.name }).from(coursesTable).where(eq(coursesTable.id, courseId));
    historyEntries.push({ studentId: id, field: "Kurs", oldValue: existing.courseName ?? String(existing.courseId), newValue: newCourse?.name ?? String(courseId), changedBy });
  }
  if (existing.teacherId !== teacherId) {
    const [newTeacher] = await db.select({ fullName: teachersTable.fullName }).from(teachersTable).where(eq(teachersTable.id, teacherId));
    historyEntries.push({ studentId: id, field: "O'qituvchi", oldValue: existing.teacherName ?? String(existing.teacherId), newValue: newTeacher?.fullName ?? String(teacherId), changedBy });
  }
  if (existing.shift !== shift) {
    historyEntries.push({ studentId: id, field: "Smena", oldValue: existing.shift, newValue: shift, changedBy });
  }
  if (existing.status !== status) {
    const statusLabel: Record<string, string> = { active: "Faol", stopped: "To'xtatilgan", graduated: "Bitirgan" };
    historyEntries.push({ studentId: id, field: "Holat", oldValue: statusLabel[existing.status] ?? existing.status, newValue: statusLabel[status] ?? status, changedBy });
  }
  if ((existing.weeklyDays ?? 5) !== (weeklyDays ?? 5)) {
    historyEntries.push({ studentId: id, field: "Haftalik kun", oldValue: `${existing.weeklyDays ?? 5} kun`, newValue: `${weeklyDays ?? 5} kun`, changedBy });
  }

  if (historyEntries.length > 0) {
    await db.insert(studentHistoryTable).values(historyEntries);
  }

  const [course] = await db.select({ monthlyFee: coursesTable.monthlyFee }).from(coursesTable).where(eq(coursesTable.id, courseId));
  const courseMonthlyFee = course ? parseFloat(course.monthlyFee as string) : 0;
  const customFee = updated.customMonthlyFee ? parseFloat(updated.customMonthlyFee as string) : null;
  return res.json({
    ...updated,
    age: calcAge(updated.birthDate),
    debt: parseFloat(updated.debt as string),
    weeklyDays: updated.weeklyDays ?? 5,
    scheduleDays: updated.scheduleDays ?? "1,2,3,4,5",
    courseName: "",
    teacherName: "",
    courseMonthlyFee,
    customMonthlyFee: customFee,
    monthlyFee: customFee ?? courseMonthlyFee,
  });
});

router.get("/:id/history", requirePermission("oquvchilar", "canView"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  if (!(await canAccessStudent(req.authUser, id))) {
    return res.status(403).json({ error: "Bu o'quvchiga ruxsatingiz yo'q" });
  }
  const history = await db
    .select()
    .from(studentHistoryTable)
    .where(eq(studentHistoryTable.studentId, id))
    .orderBy(desc(studentHistoryTable.changedAt));
  return res.json({ data: history });
});

router.delete("/:id", requirePermission("oquvchilar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const payCount = await db.transaction(async tx => {
    const [resCount] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentsTable)
      .where(eq(paymentsTable.studentId, id));
    if (resCount.count > 0) return resCount.count;

    await tx.delete(examsTable).where(eq(examsTable.studentId, id));
    await tx.delete(attendanceTable).where(eq(attendanceTable.studentId, id));
    await tx.delete(certificatesTable).where(eq(certificatesTable.studentId, id));
    await tx.delete(studentsTable).where(eq(studentsTable.id, id));
    return 0;
  });

  if (payCount > 0) {
    return res.status(409).json({
      error: `Bu o'quvchiga ${payCount} ta to'lov bog'liq. Avval to'lovlarni o'chiring.`,
    });
  }

  return res.status(204).send();
});

export default router;
