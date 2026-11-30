import { Router } from "express";
import { db } from "@workspace/db";
import { paymentsTable, expensesTable, studentsTable, coursesTable, teachersTable, attendanceTable, studentPeriodsTable } from "@workspace/db";
import { eq, gte, lte, and, sql, asc } from "drizzle-orm";
import { GetFinancialReportQueryParams } from "@workspace/api-zod";
import * as XLSX from "xlsx";
import { syncPeriods } from "./periods";

const router = Router();

router.get("/financial", async (req, res) => {
  const query = GetFinancialReportQueryParams.safeParse(req.query);
  const startDate = query.success ? query.data.startDate : undefined;
  const endDate = query.success ? query.data.endDate : undefined;
  const courseId = query.success ? query.data.courseId : undefined;
  const teacherId = query.success ? query.data.teacherId : undefined;

  const payConditions = [];
  if (startDate) payConditions.push(gte(paymentsTable.date, startDate as unknown as string));
  if (endDate) payConditions.push(lte(paymentsTable.date, endDate as unknown as string));
  if (courseId || teacherId) {
    if (courseId) payConditions.push(eq(studentsTable.courseId, courseId));
    if (teacherId) payConditions.push(eq(studentsTable.teacherId, teacherId));
  }

  const expConditions = [];
  if (startDate) expConditions.push(gte(expensesTable.date, startDate as unknown as string));
  if (endDate) expConditions.push(lte(expensesTable.date, endDate as unknown as string));

  const payments = (courseId || teacherId)
    ? await db.select({ id: paymentsTable.id, studentId: paymentsTable.studentId, amount: paymentsTable.amount, paymentType: paymentsTable.paymentType, date: paymentsTable.date, note: paymentsTable.note, receiptNumber: paymentsTable.receiptNumber })
        .from(paymentsTable)
        .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
        .where(payConditions.length ? and(...payConditions) : undefined)
    : await db.select().from(paymentsTable).where(payConditions.length ? and(...payConditions) : undefined);
  const expenses = await db.select().from(expensesTable).where(expConditions.length ? and(...expConditions) : undefined);

  const totalPayments = payments.reduce((sum, p) => sum + parseFloat(p.amount as string), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + parseFloat(e.amount as string), 0);

  const paymentsByType: Record<string, number> = {};
  for (const p of payments) {
    paymentsByType[p.paymentType] = (paymentsByType[p.paymentType] || 0) + parseFloat(p.amount as string);
  }

  const payByCourse = await db
    .select({
      courseId: studentsTable.courseId,
      courseName: coursesTable.name,
      total: sql<number>`sum(${paymentsTable.amount})::float`,
    })
    .from(paymentsTable)
    .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(payConditions.length ? and(...payConditions) : undefined)
    .groupBy(studentsTable.courseId, coursesTable.name);

  const payByTeacher = await db
    .select({
      teacherId: studentsTable.teacherId,
      teacherName: teachersTable.fullName,
      total: sql<number>`sum(${paymentsTable.amount})::float`,
    })
    .from(paymentsTable)
    .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(payConditions.length ? and(...payConditions) : undefined)
    .groupBy(studentsTable.teacherId, teachersTable.fullName);

  const debtorStudents = await db
    .select({
      studentId: studentsTable.id,
      fullName: studentsTable.fullName,
      courseName: coursesTable.name,
      shift: studentsTable.shift,
      debt: studentsTable.debt,
      phone: studentsTable.phone,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.status, "active"));

  const debtors = debtorStudents
    .filter(s => parseFloat(s.debt as string) > 0)
    .map(s => ({
      studentId: s.studentId,
      fullName: s.fullName,
      courseName: s.courseName || "",
      shift: s.shift,
      debt: parseFloat(s.debt as string),
      phone: s.phone,
    }));

  return res.json({
    totalPayments,
    totalExpenses,
    netProfit: totalPayments - totalExpenses,
    paymentsByType,
    paymentsByCourse: payByCourse.map(r => ({
      courseId: r.courseId || 0,
      courseName: r.courseName || "",
      total: r.total || 0,
    })),
    paymentsByTeacher: payByTeacher.map(r => ({
      teacherId: r.teacherId || 0,
      teacherName: r.teacherName || "",
      total: r.total || 0,
    })),
    debtors,
  });
});

router.get("/debtors", async (req, res) => {
  const students = await db
    .select({
      studentId: studentsTable.id,
      fullName: studentsTable.fullName,
      courseName: coursesTable.name,
      shift: studentsTable.shift,
      debt: studentsTable.debt,
      phone: studentsTable.phone,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.status, "active"));

  const debtors = students
    .filter(s => parseFloat(s.debt as string) > 0)
    .map(s => ({
      studentId: s.studentId,
      fullName: s.fullName,
      courseName: s.courseName || "",
      shift: s.shift,
      debt: parseFloat(s.debt as string),
      phone: s.phone,
    }));

  return res.json(debtors);
});

// GET /api/reports/students-billing?month=YYYY-MM
// Yangi formulaga asosida: barcha o'quvchilar uchun kumulyativ balans + shu oy ma'lumotlari
router.get("/students-billing", async (req, res) => {
  const month = (req.query.month as string) || (() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();
  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  // Barcha aktiv o'quvchilar
  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      phone: studentsTable.phone,
      shift: studentsTable.shift,
      weeklyDays: studentsTable.weeklyDays,
      courseId: studentsTable.courseId,
      courseName: coursesTable.name,
      courseMonthlyFee: coursesTable.monthlyFee,
      teacherName: teachersTable.fullName,
      customMonthlyFee: studentsTable.customMonthlyFee,
      openingBalance: studentsTable.openingBalance,
      startDate: studentsTable.startDate,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(eq(studentsTable.status, "active"))
    .orderBy(asc(studentsTable.fullName));

  if (students.length === 0) return res.json({ data: [], summary: {}, month });

  const ids = students.map(s => s.id);

  // Jami to'lovlar (barcha vaqt)
  const allPaid = await db.select({
    studentId: paymentsTable.studentId,
    total: sql<string>`coalesce(sum(${paymentsTable.amount}),0)`,
  }).from(paymentsTable).where(sql`${paymentsTable.studentId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]`)})`).groupBy(paymentsTable.studentId);

  // Jami kelgan kunlar (barcha vaqt)
  const allPresent = await db.select({
    studentId: attendanceTable.studentId,
    count: sql<number>`count(*)::int`,
  }).from(attendanceTable).where(and(
    sql`${attendanceTable.studentId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]`)})`,
    eq(attendanceTable.status, "present"),
  )).groupBy(attendanceTable.studentId);

  // Shu oyda kelgan kunlar
  const monthPresent = await db.select({
    studentId: attendanceTable.studentId,
    count: sql<number>`count(*)::int`,
  }).from(attendanceTable).where(and(
    sql`${attendanceTable.studentId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]`)})`,
    eq(attendanceTable.status, "present"),
    sql`${attendanceTable.date} >= ${monthStart}`,
    sql`${attendanceTable.date} <= ${monthEnd}`,
  )).groupBy(attendanceTable.studentId);

  // Shu oyda to'lovlar
  const monthPaid = await db.select({
    studentId: paymentsTable.studentId,
    total: sql<string>`coalesce(sum(${paymentsTable.amount}),0)`,
  }).from(paymentsTable).where(and(
    sql`${paymentsTable.studentId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]`)})`,
    sql`${paymentsTable.date} >= ${monthStart}`,
    sql`${paymentsTable.date} <= ${monthEnd}`,
  )).groupBy(paymentsTable.studentId);

  const allPaidMap = new Map(allPaid.map(r => [r.studentId, parseFloat(r.total) || 0]));
  const allPresentMap = new Map(allPresent.map(r => [r.studentId, r.count || 0]));
  const monthPresentMap = new Map(monthPresent.map(r => [r.studentId, r.count || 0]));
  const monthPaidMap = new Map(monthPaid.map(r => [r.studentId, parseFloat(r.total) || 0]));

  const data = students.map(s => {
    const courseMonthlyFee = parseFloat(s.courseMonthlyFee as string) || 0;
    const customMonthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const openingBalance = parseFloat(s.openingBalance as string) || 0;
    const weeklyDays = s.weeklyDays || 5;
    const avgDaysPerMonth = weeklyDays === 3 ? 12 : 20;
    const dailyRate = monthlyFee > 0 ? monthlyFee / avgDaysPerMonth : 0;

    const totalPaid = allPaidMap.get(s.id) || 0;
    const totalPresentDays = allPresentMap.get(s.id) || 0;
    const monthPresentDays = monthPresentMap.get(s.id) || 0;
    const monthPaidAmount = monthPaidMap.get(s.id) || 0;
    const totalOwed = Math.round(totalPresentDays * dailyRate);
    const balance = Math.round(openingBalance + totalPaid - totalOwed);
    const netDebt = balance < 0 ? Math.abs(balance) : 0;
    const netCredit = balance > 0 ? balance : 0;

    return {
      studentId: s.id,
      fullName: s.fullName,
      phone: s.phone,
      courseName: s.courseName || "",
      teacherName: s.teacherName || "",
      shift: s.shift,
      monthlyFee,
      weeklyDays,
      dailyRate: Math.round(dailyRate),
      openingBalance,
      totalPaid,
      totalPresentDays,
      monthPresentDays,
      monthPaidAmount,
      totalOwed,
      balance,
      netDebt,
      netCredit,
    };
  });

  const summary = {
    totalStudents: data.length,
    totalPaid: data.reduce((s, r) => s + r.totalPaid, 0),
    totalDebt: data.reduce((s, r) => s + r.netDebt, 0),
    totalCredit: data.reduce((s, r) => s + r.netCredit, 0),
    totalPresentDays: data.reduce((s, r) => s + r.totalPresentDays, 0),
  };

  return res.json({ data, summary, month });
});

// GET /api/reports/monthly-billing?month=YYYY-MM
// Kredit zanjiri tizimida barcha o'quvchilar uchun oylik hisob-kitob
router.get("/monthly-billing", async (req, res) => {
  const month = (req.query.month as string) || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();

  // Oyning boshlanish va tugash sanasini hisoblash
  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const nextMonth = new Date(year, mon, 1); // JS: month 0-indexed, mon = 1-indexed → next month
  const monthEnd = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;

  // Shu oy ichida aktiv bo'lgan davrlarni olish
  const periods = await db
    .select({
      id: studentPeriodsTable.id,
      studentId: studentPeriodsTable.studentId,
      startDate: studentPeriodsTable.startDate,
      endDate: studentPeriodsTable.endDate,
      basePaymentAmount: studentPeriodsTable.basePaymentAmount,
      previousDebtAmount: studentPeriodsTable.previousDebtAmount,
      previousCreditAmount: studentPeriodsTable.previousCreditAmount,
      requiredPaymentAmount: studentPeriodsTable.requiredPaymentAmount,
      paidAmount: studentPeriodsTable.paidAmount,
      debtAmount: studentPeriodsTable.debtAmount,
      creditAmount: studentPeriodsTable.creditAmount,
      paymentStatus: studentPeriodsTable.paymentStatus,
      status: studentPeriodsTable.status,
      totalSessions: studentPeriodsTable.totalSessions,
      totalHours: studentPeriodsTable.totalHours,
      fullName: studentsTable.fullName,
      phone: studentsTable.phone,
      shift: studentsTable.shift,
      courseName: coursesTable.name,
      teacherName: teachersTable.fullName,
    })
    .from(studentPeriodsTable)
    .leftJoin(studentsTable, eq(studentPeriodsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(and(
      sql`${studentPeriodsTable.startDate} >= ${monthStart}`,
      sql`${studentPeriodsTable.startDate} < ${monthEnd}`,
    ))
    .orderBy(asc(studentsTable.fullName));

  const data = periods.map(p => ({
    studentId: p.studentId,
    fullName: p.fullName || "",
    phone: p.phone || "",
    courseName: p.courseName || "",
    teacherName: p.teacherName || "",
    shift: p.shift || "",
    startDate: p.startDate,
    endDate: p.endDate,
    status: p.status,
    basePaymentAmount: parseFloat(p.basePaymentAmount as string),
    previousDebtAmount: parseFloat(p.previousDebtAmount as string),
    previousCreditAmount: parseFloat(p.previousCreditAmount as string),
    requiredPaymentAmount: parseFloat(p.requiredPaymentAmount as string),
    paidAmount: parseFloat(p.paidAmount as string),
    debtAmount: parseFloat(p.debtAmount as string),
    creditAmount: parseFloat(p.creditAmount as string),
    paymentStatus: p.paymentStatus,
    totalSessions: p.totalSessions,
    totalHours: parseFloat(p.totalHours as string),
  }));

  const summary = {
    totalStudents: data.length,
    totalRequired: data.reduce((s, r) => s + r.requiredPaymentAmount, 0),
    totalPaid: data.reduce((s, r) => s + r.paidAmount, 0),
    totalDebt: data.reduce((s, r) => s + r.debtAmount, 0),
    totalCredit: data.reduce((s, r) => s + r.creditAmount, 0),
    totalSessions: data.reduce((s, r) => s + r.totalSessions, 0),
    totalHours: data.reduce((s, r) => s + r.totalHours, 0),
  };

  return res.json({ data, summary, month });
});

// Excel export - oylik hisob-kitob
router.get("/export/monthly-billing", async (req, res) => {
  const month = (req.query.month as string) || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();

  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const nextMonth = new Date(year, mon, 1);
  const monthEnd = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;

  const periods = await db
    .select({
      id: studentPeriodsTable.id,
      studentId: studentPeriodsTable.studentId,
      startDate: studentPeriodsTable.startDate,
      endDate: studentPeriodsTable.endDate,
      basePaymentAmount: studentPeriodsTable.basePaymentAmount,
      previousDebtAmount: studentPeriodsTable.previousDebtAmount,
      previousCreditAmount: studentPeriodsTable.previousCreditAmount,
      requiredPaymentAmount: studentPeriodsTable.requiredPaymentAmount,
      paidAmount: studentPeriodsTable.paidAmount,
      debtAmount: studentPeriodsTable.debtAmount,
      creditAmount: studentPeriodsTable.creditAmount,
      paymentStatus: studentPeriodsTable.paymentStatus,
      totalSessions: studentPeriodsTable.totalSessions,
      totalHours: studentPeriodsTable.totalHours,
      fullName: studentsTable.fullName,
      phone: studentsTable.phone,
      shift: studentsTable.shift,
      courseName: coursesTable.name,
      teacherName: teachersTable.fullName,
    })
    .from(studentPeriodsTable)
    .leftJoin(studentsTable, eq(studentPeriodsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(and(
      sql`${studentPeriodsTable.startDate} >= ${monthStart}`,
      sql`${studentPeriodsTable.startDate} < ${monthEnd}`,
    ))
    .orderBy(asc(studentsTable.fullName));

  const rows = periods.map(p => ({
    "F.I.Sh": p.fullName || "",
    "Telefon": p.phone || "",
    "Kurs": p.courseName || "",
    "O'qituvchi": p.teacherName || "",
    "Smena": p.shift || "",
    "Davr boshi": p.startDate,
    "Davr oxiri": p.endDate,
    "Oylik to'lov (so'm)": parseFloat(p.basePaymentAmount as string),
    "Oldingi qarz (so'm)": parseFloat(p.previousDebtAmount as string),
    "Oldingi ortiqcha (so'm)": parseFloat(p.previousCreditAmount as string),
    "Jami kerak (so'm)": parseFloat(p.requiredPaymentAmount as string),
    "To'langan (so'm)": parseFloat(p.paidAmount as string),
    "Qarz (so'm)": parseFloat(p.debtAmount as string),
    "Ortiqcha (so'm)": parseFloat(p.creditAmount as string),
    "Kelgan kunlar": p.totalSessions,
    "O'qigan soat": parseFloat(p.totalHours as string),
    "To'lov holati": p.paymentStatus,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, `Hisob-kitob ${month}`);
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="hisob-kitob-${month}.xlsx"`);
  return res.send(buf);
});

// Excel export - students
router.get("/export/students", async (req, res) => {
  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      phone: studentsTable.phone,
      startDate: studentsTable.startDate,
      courseName: coursesTable.name,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      weeklyDays: studentsTable.weeklyDays,
      status: studentsTable.status,
      debt: studentsTable.debt,
      attendanceDays: studentsTable.attendanceDays,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id));

  const rows = students.map(s => ({
    "ID": s.id,
    "F.I.Sh": s.fullName,
    "Telefon": s.phone,
    "Kurs": s.courseName || "",
    "O'qituvchi": s.teacherName || "",
    "Smena": s.shift,
    "Hafta kuni": s.weeklyDays === 3 ? "3 kun" : "5 kun",
    "Holati": s.status === "active" ? "Faol" : s.status === "graduated" ? "Bitirgan" : "To'xtatilgan",
    "Qarz (so'm)": parseFloat(s.debt as string),
    "Davomat kunlari": s.attendanceDays,
    "Boshlanish sanasi": s.startDate,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "O'quvchilar");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="oquvchilar.xlsx"`);
  return res.send(buf);
});

// Excel export - financial report
router.get("/export/financial", async (req, res) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;

  const payConditions = [];
  if (startDate) payConditions.push(gte(paymentsTable.date, startDate));
  if (endDate) payConditions.push(lte(paymentsTable.date, endDate));

  const payments = await db
    .select({
      date: paymentsTable.date,
      amount: paymentsTable.amount,
      paymentType: paymentsTable.paymentType,
      studentName: studentsTable.fullName,
      courseName: coursesTable.name,
    })
    .from(paymentsTable)
    .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(payConditions.length ? and(...payConditions) : undefined);

  const expConditions = [];
  if (startDate) expConditions.push(gte(expensesTable.date, startDate));
  if (endDate) expConditions.push(lte(expensesTable.date, endDate));
  const expenses = await db.select().from(expensesTable).where(expConditions.length ? and(...expConditions) : undefined);

  const wb = XLSX.utils.book_new();

  const payRows = payments.map(p => ({
    "Sana": p.date,
    "O'quvchi": p.studentName || "",
    "Kurs": p.courseName || "",
    "Summa (so'm)": parseFloat(p.amount as string),
    "To'lov turi": p.paymentType === "cash" ? "Naqd" : p.paymentType === "card" ? "Karta" : "Bank",
  }));
  const expRows = expenses.map(e => ({
    "Sana": e.date,
    "Nomi": e.name,
    "Summa (so'm)": parseFloat(e.amount as string),
    "Izoh": e.note || "",
  }));

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(payRows), "To'lovlar");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), "Xarajatlar");

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="moliyaviy-hisobot.xlsx"`);
  return res.send(buf);
});

// Excel export - debtors
router.get("/export/debtors", async (req, res) => {
  const students = await db
    .select({
      fullName: studentsTable.fullName,
      phone: studentsTable.phone,
      courseName: coursesTable.name,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      debt: studentsTable.debt,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(eq(studentsTable.status, "active"));

  const rows = students
    .filter(s => parseFloat(s.debt as string) > 0)
    .sort((a, b) => parseFloat(b.debt as string) - parseFloat(a.debt as string))
    .map(s => ({
      "F.I.Sh": s.fullName,
      "Telefon": s.phone,
      "Kurs": s.courseName || "",
      "O'qituvchi": s.teacherName || "",
      "Smena": s.shift,
      "Qarz (so'm)": parseFloat(s.debt as string),
    }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Qarzdorlar");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="qarzdorlar.xlsx"`);
  return res.send(buf);
});

// Notifications - computed from data
router.get("/notifications", async (req, res) => {
  const notifications: Array<{ type: string; title: string; message: string; severity: string; data?: any }> = [];

  // Debtors
  const debtors = await db
    .select({ id: studentsTable.id, fullName: studentsTable.fullName, debt: studentsTable.debt, phone: studentsTable.phone })
    .from(studentsTable)
    .where(eq(studentsTable.status, "active"));

  const debtorList = debtors.filter(s => parseFloat(s.debt as string) > 0);
  if (debtorList.length > 0) {
    notifications.push({
      type: "debt",
      severity: "error",
      title: `${debtorList.length} ta qarzdor o'quvchi`,
      message: `Jami qarz: ${debtorList.reduce((s, d) => s + parseFloat(d.debt as string), 0).toLocaleString("uz-UZ")} so'm`,
      data: debtorList.slice(0, 5),
    });
  }

  // Low attendance this month
  const today = new Date();
  const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const daysElapsed = today.getDate();

  if (daysElapsed >= 7) {
    const lowAttendance = [];
    for (const s of debtors.slice(0, 30)) {
      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(attendanceTable)
        .where(and(eq(attendanceTable.studentId, s.id), eq(attendanceTable.status, "present"), sql`${attendanceTable.date} >= ${monthStart}`));
      const expected = Math.ceil(daysElapsed * 5 / 7);
      if (cnt.count < expected * 0.5 && expected > 2) {
        lowAttendance.push({ id: s.id, fullName: s.fullName, attended: cnt.count, expected });
      }
    }
    if (lowAttendance.length > 0) {
      notifications.push({
        type: "attendance",
        severity: "warning",
        title: `${lowAttendance.length} ta o'quvchi kam kelmoqda`,
        message: "Bu oy 50% dan kam kelgan o'quvchilar",
        data: lowAttendance.slice(0, 5),
      });
    }
  }

  return res.json({ notifications, total: notifications.length });
});

export default router;
