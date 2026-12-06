import { Router } from "express";
import { db } from "@workspace/db";
import {
  paymentsTable,
  expensesTable,
  studentsTable,
  coursesTable,
  teachersTable,
  attendanceTable,
  studentPeriodsTable,
  settingsTable,
} from "@workspace/db";
import { eq, gte, lte, and, sql, asc, inArray } from "drizzle-orm";
import { GetFinancialReportQueryParams } from "@workspace/api-zod";
import * as XLSX from "xlsx";
import { computeStudentBalance, fetchStudentBalances, formatPaymentTypeUz } from "../lib/billing";
import { requireAnyPermission, requirePermission, userHasPermission } from "../middlewares/auth";

const router = Router();

async function fetchActiveDebtors() {
  const students = await db
    .select({
      studentId: studentsTable.id,
      fullName: studentsTable.fullName,
      courseName: coursesTable.name,
      teacherName: teachersTable.fullName,
      shift: studentsTable.shift,
      phone: studentsTable.phone,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
    .where(eq(studentsTable.status, "active"));

  const { paymentMap, presentMap } = await fetchStudentBalances(students.map(s => s.studentId));

  return students
    .map(s => {
      const monthlyFee = s.customMonthlyFee
        ? parseFloat(s.customMonthlyFee as string)
        : parseFloat((s.courseMonthlyFee as string) || "0");
      const { netDebt } = computeStudentBalance({
        monthlyFee,
        weeklyDays: s.weeklyDays,
        openingBalance: parseFloat((s.openingBalance as string) || "0"),
        totalPaid: paymentMap.get(s.studentId) ?? 0,
        presentDays: presentMap.get(s.studentId) ?? 0,
      });
      return {
        studentId: s.studentId,
        fullName: s.fullName,
        courseName: s.courseName || "",
        teacherName: s.teacherName || "",
        shift: s.shift,
        debt: netDebt,
        phone: s.phone,
      };
    })
    .filter(s => s.debt > 0)
    .sort((a, b) => b.debt - a.debt);
}

router.get("/financial", requirePermission("hisobotlar", "canView"), async (req, res) => {
  const query = GetFinancialReportQueryParams.safeParse(req.query);
  const startDate = query.success ? query.data.startDate : undefined;
  const endDate = query.success ? query.data.endDate : undefined;
  const courseId = query.success ? query.data.courseId : undefined;
  const teacherId = query.success ? query.data.teacherId : undefined;

  const payConditions = [eq(paymentsTable.status, "active")];
  if (startDate) payConditions.push(gte(paymentsTable.date, startDate as unknown as string));
  if (endDate) payConditions.push(lte(paymentsTable.date, endDate as unknown as string));
  if (courseId) payConditions.push(eq(studentsTable.courseId, courseId));
  if (teacherId) payConditions.push(eq(studentsTable.teacherId, teacherId));

  const expConditions = [eq(expensesTable.status, "active")];
  if (startDate) expConditions.push(gte(expensesTable.date, startDate as unknown as string));
  if (endDate) expConditions.push(lte(expensesTable.date, endDate as unknown as string));

  const [payments, expenses, payByCourse, payByTeacher, debtors] = await Promise.all([
    courseId || teacherId
      ? db
          .select({
            id: paymentsTable.id,
            studentId: paymentsTable.studentId,
            amount: paymentsTable.amount,
            paymentType: paymentsTable.paymentType,
            date: paymentsTable.date,
          })
          .from(paymentsTable)
          .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
          .where(payConditions.length ? and(...payConditions) : undefined)
      : db.select().from(paymentsTable).where(payConditions.length ? and(...payConditions) : undefined),
    db.select().from(expensesTable).where(expConditions.length ? and(...expConditions) : undefined),
    db
      .select({
        courseId: studentsTable.courseId,
        courseName: coursesTable.name,
        total: sql<number>`sum(${paymentsTable.amount})::float`,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
      .where(payConditions.length ? and(...payConditions) : undefined)
      .groupBy(studentsTable.courseId, coursesTable.name),
    db
      .select({
        teacherId: studentsTable.teacherId,
        teacherName: teachersTable.fullName,
        total: sql<number>`sum(${paymentsTable.amount})::float`,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id))
      .where(payConditions.length ? and(...payConditions) : undefined)
      .groupBy(studentsTable.teacherId, teachersTable.fullName),
    fetchActiveDebtors(),
  ]);

  const totalPayments = (payments as Array<{ amount: string; paymentType: string }>).reduce(
    (sum, p) => sum + parseFloat(p.amount),
    0,
  );
  const totalExpenses = expenses.reduce((sum, e) => sum + parseFloat(e.amount as string), 0);

  const paymentsByType: Record<string, number> = {};
  for (const p of payments as Array<{ amount: string; paymentType: string }>) {
    paymentsByType[p.paymentType] = (paymentsByType[p.paymentType] || 0) + parseFloat(p.amount);
  }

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
    debtors: debtors.map(({ teacherName: _t, ...rest }) => rest),
  });
});

router.get("/debtors", requirePermission("hisobotlar", "canView"), async (_req, res) => {
  const debtors = await fetchActiveDebtors();
  return res.json(debtors.map(({ teacherName: _t, ...rest }) => rest));
});

router.get("/students-billing", requirePermission("hisobotlar", "canView"), async (req, res) => {
  const month =
    (req.query.month as string) ||
    (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    })();
  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const monthEnd = `${year}-${String(mon).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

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
  const [{ paymentMap: allPaidMap, presentMap: allPresentMap }, monthPresent, monthPaid] = await Promise.all([
    fetchStudentBalances(ids),
    db
      .select({
        studentId: attendanceTable.studentId,
        count: sql<number>`count(*)::int`,
      })
      .from(attendanceTable)
      .where(
        and(
          inArray(attendanceTable.studentId, ids),
          eq(attendanceTable.status, "present"),
          sql`${attendanceTable.date} >= ${monthStart}`,
          sql`${attendanceTable.date} <= ${monthEnd}`,
        ),
      )
      .groupBy(attendanceTable.studentId),
    db
      .select({
        studentId: paymentsTable.studentId,
        total: sql<string>`coalesce(sum(${paymentsTable.amount}), 0)`,
      })
      .from(paymentsTable)
      .where(
        and(
          inArray(paymentsTable.studentId, ids),
          eq(paymentsTable.status, "active"),
          sql`${paymentsTable.date} >= ${monthStart}`,
          sql`${paymentsTable.date} <= ${monthEnd}`,
        ),
      )
      .groupBy(paymentsTable.studentId),
  ]);

  const monthPresentMap = new Map(monthPresent.map(r => [r.studentId, r.count || 0]));
  const monthPaidMap = new Map(monthPaid.map(r => [r.studentId, parseFloat(r.total) || 0]));

  const data = students.map(s => {
    const courseMonthlyFee = parseFloat(s.courseMonthlyFee as string) || 0;
    const customMonthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : null;
    const monthlyFee = customMonthlyFee ?? courseMonthlyFee;
    const openingBalance = parseFloat(s.openingBalance as string) || 0;
    const weeklyDays = s.weeklyDays || 5;
    const totalPaid = allPaidMap.get(s.id) || 0;
    const totalPresentDays = allPresentMap.get(s.id) || 0;
    const { dailyRate, totalOwed, balance, netDebt, netCredit } = computeStudentBalance({
      monthlyFee,
      weeklyDays,
      openingBalance,
      totalPaid,
      presentDays: totalPresentDays,
    });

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
      monthPresentDays: monthPresentMap.get(s.id) || 0,
      monthPaidAmount: monthPaidMap.get(s.id) || 0,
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

router.get("/monthly-billing", requirePermission("hisobotlar", "canView"), async (req, res) => {
  const month =
    (req.query.month as string) ||
    (() => {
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
    .where(and(sql`${studentPeriodsTable.startDate} >= ${monthStart}`, sql`${studentPeriodsTable.startDate} < ${monthEnd}`))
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

router.get("/export/monthly-billing", requirePermission("hisobotlar", "canExport"), async (req, res) => {
  const month =
    (req.query.month as string) ||
    (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    })();

  const [year, mon] = month.split("-").map(Number);
  const monthStart = `${year}-${String(mon).padStart(2, "0")}-01`;
  const nextMonth = new Date(year, mon, 1);
  const monthEnd = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-01`;

  const periods = await db
    .select({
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
    .where(and(sql`${studentPeriodsTable.startDate} >= ${monthStart}`, sql`${studentPeriodsTable.startDate} < ${monthEnd}`))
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

router.get(
  "/export/students",
  requireAnyPermission([
    ["hisobotlar", "canExport"],
    ["oquvchilar", "canExport"],
    ["oquvchilar", "canView"],
  ]),
  async (_req, res) => {
    const students = await db
      .select({
        id: studentsTable.id,
        fullName: studentsTable.fullName,
        phone: studentsTable.phone,
        startDate: studentsTable.startDate,
        courseName: coursesTable.name,
        courseMonthlyFee: coursesTable.monthlyFee,
        customMonthlyFee: studentsTable.customMonthlyFee,
        openingBalance: studentsTable.openingBalance,
        teacherName: teachersTable.fullName,
        shift: studentsTable.shift,
        weeklyDays: studentsTable.weeklyDays,
        status: studentsTable.status,
        attendanceDays: studentsTable.attendanceDays,
      })
      .from(studentsTable)
      .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
      .leftJoin(teachersTable, eq(studentsTable.teacherId, teachersTable.id));

    const { paymentMap, presentMap } = await fetchStudentBalances(students.map(s => s.id));

    const rows = students.map(s => {
      const monthlyFee = s.customMonthlyFee
        ? parseFloat(s.customMonthlyFee as string)
        : parseFloat((s.courseMonthlyFee as string) || "0");
      const { netDebt } = computeStudentBalance({
        monthlyFee,
        weeklyDays: s.weeklyDays,
        openingBalance: parseFloat((s.openingBalance as string) || "0"),
        totalPaid: paymentMap.get(s.id) ?? 0,
        presentDays: presentMap.get(s.id) ?? 0,
      });

      return {
        "ID": s.id,
        "F.I.Sh": s.fullName,
        "Telefon": s.phone,
        "Kurs": s.courseName || "",
        "O'qituvchi": s.teacherName || "",
        "Smena": s.shift,
        "Hafta kuni": s.weeklyDays === 3 ? "3 kun" : "5 kun",
        "Holati": s.status === "active" ? "Faol" : s.status === "graduated" ? "Bitirgan" : "To'xtatilgan",
        "Qarz (so'm)": netDebt,
        "Davomat kunlari": presentMap.get(s.id) ?? s.attendanceDays,
        "Boshlanish sanasi": s.startDate,
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "O'quvchilar");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="oquvchilar.xlsx"`);
    return res.send(buf);
  },
);

router.get("/export/financial", requirePermission("hisobotlar", "canExport"), async (req, res) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const courseId = req.query.courseId ? Number(req.query.courseId) : undefined;
  const teacherId = req.query.teacherId ? Number(req.query.teacherId) : undefined;

  const payConditions = [];
  if (startDate) payConditions.push(gte(paymentsTable.date, startDate));
  if (endDate) payConditions.push(lte(paymentsTable.date, endDate));
  if (courseId) payConditions.push(eq(studentsTable.courseId, courseId));
  if (teacherId) payConditions.push(eq(studentsTable.teacherId, teacherId));

  const expConditions = [];
  if (startDate) expConditions.push(gte(expensesTable.date, startDate));
  if (endDate) expConditions.push(lte(expensesTable.date, endDate));

  const [payments, expenses, [org]] = await Promise.all([
    db
      .select({
        id: paymentsTable.id,
        receiptNumber: paymentsTable.receiptNumber,
        fiscalReceiptNumber: paymentsTable.fiscalReceiptNumber,
        date: paymentsTable.date,
        amount: paymentsTable.amount,
        paymentType: paymentsTable.paymentType,
        status: paymentsTable.status,
        createdBy: paymentsTable.createdBy,
        note: paymentsTable.note,
        cancelledBy: paymentsTable.cancelledBy,
        cancelReason: paymentsTable.cancelReason,
        studentName: studentsTable.fullName,
        courseName: coursesTable.name,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
      .where(payConditions.length ? and(...payConditions) : undefined)
      .orderBy(asc(paymentsTable.date), asc(paymentsTable.id)),
    db
      .select()
      .from(expensesTable)
      .where(expConditions.length ? and(...expConditions) : undefined)
      .orderBy(asc(expensesTable.date), asc(expensesTable.id)),
    db
      .select({
        organizationName: settingsTable.organizationName,
        taxId: settingsTable.taxId,
        address: settingsTable.address,
      })
      .from(settingsTable)
      .limit(1),
  ]);

  const activePayments = payments.filter(p => p.status !== "cancelled");
  const cancelledPayments = payments.filter(p => p.status === "cancelled");
  const activeExpenses = expenses.filter(e => e.status !== "cancelled");

  const totalPayments = activePayments.reduce((s, p) => s + parseFloat(p.amount as string), 0);
  const totalExpenses = activeExpenses.reduce((s, e) => s + parseFloat(e.amount as string), 0);

  const payByType: Record<string, number> = {};
  for (const p of activePayments) {
    const label = formatPaymentTypeUz(p.paymentType);
    payByType[label] = (payByType[label] || 0) + parseFloat(p.amount as string);
  }
  const expByType: Record<string, number> = {};
  for (const e of activeExpenses) {
    const label = formatPaymentTypeUz(e.paymentType);
    expByType[label] = (expByType[label] || 0) + parseFloat(e.amount as string);
  }

  const summaryRows = [
    { "Ko'rsatkich": "Tashkilot", "Qiymat": org?.organizationName || "" },
    { "Ko'rsatkich": "STIR (INN)", "Qiymat": org?.taxId || "Kiritilmagan" },
    { "Ko'rsatkich": "Manzil", "Qiymat": org?.address || "" },
    { "Ko'rsatkich": "Hisobot davri", "Qiymat": `${startDate || "Boshidan"} — ${endDate || "Bugungacha"}` },
    { "Ko'rsatkich": "Jami faol tushum (so'm)", "Qiymat": totalPayments },
    ...Object.entries(payByType).map(([k, v]) => ({ "Ko'rsatkich": `  Tushum (${k})`, "Qiymat": v })),
    { "Ko'rsatkich": "Bekor qilingan to'lovlar soni", "Qiymat": cancelledPayments.length },
    { "Ko'rsatkich": "Jami faol xarajat (so'm)", "Qiymat": totalExpenses },
    ...Object.entries(expByType).map(([k, v]) => ({ "Ko'rsatkich": `  Xarajat (${k})`, "Qiymat": v })),
    { "Ko'rsatkich": "Sof qoldiq (so'm)", "Qiymat": totalPayments - totalExpenses },
  ];

  const payRows: Array<Record<string, string | number>> = payments.map(p => ({
    "Kvitansiya №": p.receiptNumber || `#${p.id}`,
    "Fiskal chek №": p.fiscalReceiptNumber || "",
    "Sana": p.date,
    "O'quvchi": p.studentName || "",
    "Kurs": p.courseName || "",
    "Summa (so'm)": parseFloat(p.amount as string),
    "To'lov turi": formatPaymentTypeUz(p.paymentType),
    "Holati": p.status === "cancelled" ? "Bekor qilingan" : "Faol",
    "Kassir": p.createdBy || "",
    "Izoh": p.status === "cancelled" ? `${p.cancelReason || "Bekor qilindi"} (${p.cancelledBy || ""})` : p.note || "",
  }));
  payRows.push({
    "Kvitansiya №": "JAMI (Faol)",
    "Fiskal chek №": "",
    "Sana": "",
    "O'quvchi": `${activePayments.length} ta to'lov`,
    "Kurs": "",
    "Summa (so'm)": totalPayments,
    "To'lov turi": "",
    "Holati": "",
    "Kassir": "",
    "Izoh": "",
  });

  const expRows: Array<Record<string, string | number>> = expenses.map(e => ({
    "Sana": e.date,
    "Kategoriya": e.category || "Boshqa",
    "Nomi": e.name,
    "To'lov turi": formatPaymentTypeUz(e.paymentType),
    "Summa (so'm)": parseFloat(e.amount as string),
    "Holati": e.status === "cancelled" ? "Bekor qilingan" : "Faol",
    "Kiritgan": e.createdBy || "",
    "Izoh": e.status === "cancelled" ? `${e.cancelReason || "Bekor qilindi"} (${e.cancelledBy || ""})` : e.note || "",
  }));
  expRows.push({
    "Sana": "JAMI (Faol)",
    "Kategoriya": "",
    "Nomi": `${activeExpenses.length} ta xarajat`,
    "To'lov turi": "",
    "Summa (so'm)": totalExpenses,
    "Holati": "",
    "Kiritgan": "",
    "Izoh": "",
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Xulosa");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(payRows), "To'lovlar");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), "Xarajatlar");

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="moliyaviy-hisobot.xlsx"`);
  return res.send(buf);
});

router.get("/export/debtors", requirePermission("hisobotlar", "canExport"), async (_req, res) => {
  const debtors = await fetchActiveDebtors();
  const rows = debtors.map(s => ({
    "F.I.Sh": s.fullName,
    "Telefon": s.phone,
    "Kurs": s.courseName,
    "O'qituvchi": s.teacherName,
    "Smena": s.shift,
    "Qarz (so'm)": s.debt,
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Qarzdorlar");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="qarzdorlar.xlsx"`);
  return res.send(buf);
});

router.get("/notifications", async (req, res) => {
  if (!req.authUser || !(await userHasPermission(req.authUser, "hisobotlar", "canView"))) {
    return res.json({ notifications: [], total: 0 });
  }

  const notifications: Array<{ type: string; title: string; message: string; severity: string; data?: any }> = [];
  const debtorList = await fetchActiveDebtors();

  if (debtorList.length > 0) {
    notifications.push({
      type: "debt",
      severity: "error",
      title: `${debtorList.length} ta qarzdor o'quvchi`,
      message: `Jami qarz: ${debtorList.reduce((s, d) => s + d.debt, 0).toLocaleString("uz-UZ")} so'm`,
      data: debtorList.slice(0, 5).map(d => ({ id: d.studentId, fullName: d.fullName, debt: d.debt, phone: d.phone })),
    });
  }

  const today = new Date();
  const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const daysElapsed = today.getDate();

  if (daysElapsed >= 7) {
    const activeStudents = await db
      .select({ id: studentsTable.id, fullName: studentsTable.fullName })
      .from(studentsTable)
      .where(eq(studentsTable.status, "active"));

    if (activeStudents.length > 0) {
      const attCounts = await db
        .select({
          studentId: attendanceTable.studentId,
          count: sql<number>`count(*)::int`,
        })
        .from(attendanceTable)
        .where(
          and(
            inArray(attendanceTable.studentId, activeStudents.map(s => s.id)),
            eq(attendanceTable.status, "present"),
            sql`${attendanceTable.date} >= ${monthStart}`,
          ),
        )
        .groupBy(attendanceTable.studentId);
      const countMap = new Map(attCounts.map(r => [r.studentId, r.count]));
      const expected = Math.ceil((daysElapsed * 5) / 7);
      const lowAttendance = activeStudents
        .map(s => ({ id: s.id, fullName: s.fullName, attended: countMap.get(s.id) ?? 0, expected }))
        .filter(s => expected > 2 && s.attended < expected * 0.5);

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
  }

  return res.json({ notifications, total: notifications.length });
});

export default router;
