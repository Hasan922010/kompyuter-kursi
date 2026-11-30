import { Router } from "express";
import { db } from "@workspace/db";
import { studentsTable, coursesTable, teachersTable, paymentsTable, attendanceTable, certificatesTable, studentHistoryTable, studentPeriodsTable } from "@workspace/db";
import { eq, ilike, sql, and, or, desc, inArray } from "drizzle-orm";
import { CreateStudentBody, GetStudentsQueryParams } from "@workspace/api-zod";
import { syncPeriods } from "./periods";

const router = Router();

function calcAge(birthDate: string): number {
  const today = new Date();
  const birth = new Date(birthDate);
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

function toDateStr(d: Date): string {
  return d.toISOString().split("T")[0];
}

/**
 * To'lov davri hisoblash algoritmi:
 * - Har bir davr o'quvchining startDate sanasidan boshlanadi
 * - Keyingi davr startDate + N oy (ayning oxirgi kuniga klamp qilinadi)
 * - Masalan: 31-yan → 28/29-fev, keyin 31-mart
 * - addMonthsSafe: original kunni saqlash, lekin oy tugaganda klamp qilish
 */
function addMonthsSafe(baseDate: Date, months: number): Date {
  const originalDay = baseDate.getDate();
  // 1-kunga o'rnatib, oy qo'shish — overflow yo'q
  const result = new Date(baseDate.getFullYear(), baseDate.getMonth() + months, 1);
  // O'sha oyning oxirgi kuni
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));
  return result;
}

function getPaymentPeriod(startDateStr: string, today: Date = new Date()) {
  const start = new Date(startDateStr + "T00:00:00");
  let n = 0;
  // n-davr: [addMonths(start, n), addMonths(start, n+1))
  while (true) {
    const periodEnd = addMonthsSafe(start, n + 1);
    if (today < periodEnd) break;
    n++;
    if (n > 120) break; // 10 yil — cheksiz loop oldini olish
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

router.get("/", async (req, res) => {
  const query = GetStudentsQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const search = query.success ? query.data.search : undefined;
  const status = query.success ? query.data.status : undefined;
  const courseId = query.success ? query.data.courseId : undefined;
  const teacherId = query.success ? query.data.teacherId : undefined;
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
    .limit(limit)
    .offset(offset);

  // Balans = jami_to'lovlar - (jami_kelgan_kunlari × kunlik_tarif)
  // Batch: har bir o'quvchi uchun jami to'lovlar va kelgan kunlar
  const studentIds = students.map(s => s.id);
  const paymentMap = new Map<number, number>();
  const presentMap = new Map<number, number>();

  if (studentIds.length > 0) {
    const [payRows, attRows] = await Promise.all([
      db.select({
        studentId: paymentsTable.studentId,
        totalPaid: sql<string>`COALESCE(SUM(${paymentsTable.amount}), 0)::text`,
      })
      .from(paymentsTable)
      .where(inArray(paymentsTable.studentId, studentIds))
      .groupBy(paymentsTable.studentId),

      db.select({
        studentId: attendanceTable.studentId,
        presentDays: sql<number>`COUNT(*)::int`,
      })
      .from(attendanceTable)
      .where(and(
        inArray(attendanceTable.studentId, studentIds),
        eq(attendanceTable.status, "present")
      ))
      .groupBy(attendanceTable.studentId),
    ]);

    for (const r of payRows) paymentMap.set(r.studentId, parseFloat(r.totalPaid) || 0);
    for (const r of attRows) presentMap.set(r.studentId, r.presentDays || 0);
  }

  const data = students.map(s => {
    const courseMonthlyFee = parseFloat(s.courseMonthlyFee as string) || 0;
    const customMonthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const weeklyDays = s.weeklyDays ?? 5;
    const openingBalance = parseFloat(s.openingBalance as string) || 0;

    // Kunlik tarif: oylik to'lov / oyiga o'rtacha dars kunlari
    const avgDaysPerMonth = weeklyDays === 3 ? 12 : 20;
    const dailyRate = monthlyFee > 0 ? monthlyFee / avgDaysPerMonth : 0;

    const totalPaid = paymentMap.get(s.id) ?? 0;
    const presentDays = presentMap.get(s.id) ?? 0;
    // Balans = boshlang'ich balans + jami to'lovlar - (kelgan_kunlar × kunlik_tarif)
    const balance = openingBalance + totalPaid - presentDays * dailyRate;
    const netDebt = balance < 0 ? Math.abs(balance) : 0;
    const netCredit = balance > 0 ? balance : 0;

    return {
      ...s,
      age: calcAge(s.birthDate),
      debt: parseFloat(s.debt as string),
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

router.post("/", async (req, res) => {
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
      birthDate: (birthDate instanceof Date ? birthDate : new Date(birthDate)).toISOString().split("T")[0],
      phone,
      extraPhone: extraPhone ?? null,
      startDate: (startDate instanceof Date ? startDate : new Date(startDate)).toISOString().split("T")[0],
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

  // Birinchi o'quv davrini avtomatik yaratish
  try {
    await syncPeriods(student.id);
  } catch (_) { /* period yaratish xatosi asosiy jarayonga ta'sir qilmasin */ }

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

// To'lov ma'lumotlari — /:id/payment-info must come before /:id
router.get("/:id/payment-info", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [row] = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      startDate: studentsTable.startDate,
      debt: studentsTable.debt,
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

  // Joriy davr uchun to'langan summani hisoblash
  const paidRows = await db
    .select({ amount: paymentsTable.amount })
    .from(paymentsTable)
    .where(
      and(
        eq(paymentsTable.studentId, id),
        sql`${paymentsTable.date} >= ${period.periodStart}`,
        sql`${paymentsTable.date} < ${period.periodEnd}`
      )
    );
  const totalPaidCurrentPeriod = paidRows.reduce((s, p) => s + parseFloat(p.amount as string), 0);

  // Jami to'langan (barcha vaqt)
  const allPaidRows = await db
    .select({ amount: paymentsTable.amount })
    .from(paymentsTable)
    .where(eq(paymentsTable.studentId, id));
  const totalPaid = allPaidRows.reduce((s, p) => s + parseFloat(p.amount as string), 0);

  // Jami qarzdorlik = DB dagi debt maydoni (yangilanib boradi)
  const debt = parseFloat(row.debt as string);

  // Joriy davr to'lov holati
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

// GET /api/students/:id/monthly-history
// O'quvchi uchun oyma-oy hisob-kitob tarixi (yangi formula)
router.get("/:id/monthly-history", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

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
  const weeklyDays = student.weeklyDays || 5;
  const avgDaysPerMonth = weeklyDays === 3 ? 12 : 20;
  const dailyRate = monthlyFee > 0 ? monthlyFee / avgDaysPerMonth : 0;
  const openingBalance = parseFloat(student.openingBalance as string) || 0;

  // Davomad oyma-oy (GROUP BY month)
  const attByMonth = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${attendanceTable.date}::date), 'YYYY-MM')`,
      presentDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'present')::int`,
      absentDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'absent')::int`,
      excusedDays: sql<number>`count(*) filter (where ${attendanceTable.status} = 'excused')::int`,
    })
    .from(attendanceTable)
    .where(eq(attendanceTable.studentId, id))
    .groupBy(sql`date_trunc('month', ${attendanceTable.date}::date)`)
    .orderBy(sql`date_trunc('month', ${attendanceTable.date}::date)`);

  // To'lovlar oyma-oy (GROUP BY month)
  const payByMonth = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${paymentsTable.date}::date), 'YYYY-MM')`,
      paidAmount: sql<string>`coalesce(sum(${paymentsTable.amount}), 0)`,
    })
    .from(paymentsTable)
    .where(eq(paymentsTable.studentId, id))
    .groupBy(sql`date_trunc('month', ${paymentsTable.date}::date)`)
    .orderBy(sql`date_trunc('month', ${paymentsTable.date}::date)`);

  // Oylar to'plamini birlashtirish
  const allMonths = new Set([
    ...attByMonth.map(r => r.month),
    ...payByMonth.map(r => r.month),
  ]);
  const sortedMonths = Array.from(allMonths).sort();

  const attMap = new Map(attByMonth.map(r => [r.month, r]));
  const payMap = new Map(payByMonth.map(r => [r.month, parseFloat(r.paidAmount) || 0]));

  // Kumulyativ hisoblar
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

router.get("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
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
  return res.json({
    ...student,
    age: calcAge(student.birthDate),
    debt: parseFloat(student.debt as string),
    weeklyDays: student.weeklyDays ?? 5,
    scheduleDays: student.scheduleDays ?? "1,2,3,4,5",
    courseName: student.courseName || "",
    teacherName: student.teacherName || "",
    courseMonthlyFee,
    customMonthlyFee,
    monthlyFee: customMonthlyFee ?? courseMonthlyFee,
  });
});

router.put("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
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

  const changedBy = (req.session as any)?.user?.username ?? "admin";

  const [updated] = await db
    .update(studentsTable)
    .set({
      fullName,
      birthDate: (birthDate instanceof Date ? birthDate : new Date(birthDate)).toISOString().split("T")[0],
      phone,
      extraPhone: extraPhone ?? null,
      startDate: (startDate instanceof Date ? startDate : new Date(startDate)).toISOString().split("T")[0],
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

router.get("/:id/history", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const history = await db
    .select()
    .from(studentHistoryTable)
    .where(eq(studentHistoryTable.studentId, id))
    .orderBy(desc(studentHistoryTable.changedAt));
  return res.json({ data: history });
});

router.delete("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [payCount] = await db.select({ count: sql<number>`count(*)::int` }).from(paymentsTable).where(eq(paymentsTable.studentId, id));
  if (payCount.count > 0) {
    return res.status(409).json({ error: `Bu o'quvchiga ${payCount.count} ta to'lov bog'liq. Avval to'lovlarni o'chiring.` });
  }

  await db.delete(attendanceTable).where(eq(attendanceTable.studentId, id));
  await db.delete(certificatesTable).where(eq(certificatesTable.studentId, id));
  await db.delete(studentsTable).where(eq(studentsTable.id, id));
  return res.status(204).send();
});

export default router;
