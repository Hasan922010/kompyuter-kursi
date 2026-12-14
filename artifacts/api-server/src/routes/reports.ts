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
} from "@workspace/db";
import { eq, gte, lte, and, sql, asc, inArray } from "drizzle-orm";
import { GetFinancialReportQueryParams } from "@workspace/api-zod";
import { computeStudentBalance, fetchStudentBalances } from "../lib/billing";
import { requirePermission, userHasPermission } from "../middlewares/auth";
import reportsExportRouter from "./reports-export";

const router = Router();
router.use("/export", reportsExportRouter);

export async function fetchActiveDebtors() {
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
    db
      .select({
        amount: paymentsTable.amount,
        paymentType: paymentsTable.paymentType,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .where(and(...payConditions)),
    db.select({ amount: expensesTable.amount }).from(expensesTable).where(and(...expConditions)),
    db
      .select({
        courseId: studentsTable.courseId,
        courseName: coursesTable.name,
        total: sql<number>`sum(${paymentsTable.amount})::float`,
      })
      .from(paymentsTable)
      .leftJoin(studentsTable, eq(paymentsTable.studentId, studentsTable.id))
      .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
      .where(and(...payConditions))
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
      .where(and(...payConditions))
      .groupBy(studentsTable.teacherId, teachersTable.fullName),
    fetchActiveDebtors(),
  ]);

  const totalPayments = payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);

  const paymentsByType: Record<string, number> = {};
  for (const p of payments) {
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

router.get("/notifications", async (req, res) => {
  if (!req.authUser || !(await userHasPermission(req.authUser, "hisobotlar", "canView"))) {
    return res.json({ notifications: [], total: 0 });
  }

  const notifications: Array<{ type: string; title: string; message: string; severity: string; data?: unknown[] }> = [];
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
