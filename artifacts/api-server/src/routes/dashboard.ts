import { Router } from "express";
import { db } from "@workspace/db";
import { studentsTable, paymentsTable, expensesTable, coursesTable, attendanceTable } from "@workspace/db";
import { eq, sql, inArray, and } from "drizzle-orm";

const router = Router();

async function calcBalances(studentIds: number[]) {
  if (studentIds.length === 0) return { payMap: new Map<number, number>(), attMap: new Map<number, number>() };
  const [payRows, attRows] = await Promise.all([
    db.select({
      studentId: paymentsTable.studentId,
      total: sql<string>`COALESCE(SUM(${paymentsTable.amount}), 0)::text`,
    }).from(paymentsTable).where(inArray(paymentsTable.studentId, studentIds)).groupBy(paymentsTable.studentId),
    db.select({
      studentId: attendanceTable.studentId,
      days: sql<number>`COUNT(*)::int`,
    }).from(attendanceTable).where(and(inArray(attendanceTable.studentId, studentIds), eq(attendanceTable.status, "present"))).groupBy(attendanceTable.studentId),
  ]);
  const payMap = new Map(payRows.map(r => [r.studentId, parseFloat(r.total) || 0]));
  const attMap = new Map(attRows.map(r => [r.studentId, r.days || 0]));
  return { payMap, attMap };
}

router.get("/stats", async (req, res) => {
  const allStudents = await db
    .select({
      id: studentsTable.id,
      status: studentsTable.status,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id));

  const totalStudents = allStudents.length;
  const activeStudents = allStudents.filter(s => s.status === "active").length;
  const graduates = allStudents.filter(s => s.status === "graduated").length;

  const activeIds = allStudents.filter(s => s.status === "active").map(s => s.id);
  const { payMap, attMap } = await calcBalances(activeIds);

  let debtors = 0;
  for (const s of allStudents.filter(s => s.status === "active")) {
    const monthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : parseFloat(s.courseMonthlyFee as string || "0");
    const avgDays = (s.weeklyDays ?? 5) === 3 ? 12 : 20;
    const dailyRate = monthlyFee / avgDays;
    const openingBalance = parseFloat(s.openingBalance as string || "0");
    const balance = openingBalance + (payMap.get(s.id) ?? 0) - (attMap.get(s.id) ?? 0) * dailyRate;
    if (balance < 0) debtors++;
  }

  const [payments, expenses] = await Promise.all([
    db.select({ total: sql<string>`coalesce(sum(amount), 0)` }).from(paymentsTable),
    db.select({ total: sql<string>`coalesce(sum(amount), 0)` }).from(expensesTable),
  ]);

  const totalPayments = parseFloat(payments[0]?.total || "0");
  const totalExpenses = parseFloat(expenses[0]?.total || "0");

  return res.json({ totalStudents, activeStudents, totalPayments, totalExpenses, netProfit: totalPayments - totalExpenses, graduates, debtors });
});

router.get("/upcoming-payments", async (req, res) => {
  const students = await db
    .select({
      id: studentsTable.id,
      fullName: studentsTable.fullName,
      shift: studentsTable.shift,
      weeklyDays: studentsTable.weeklyDays,
      customMonthlyFee: studentsTable.customMonthlyFee,
      courseName: coursesTable.name,
      courseMonthlyFee: coursesTable.monthlyFee,
      openingBalance: studentsTable.openingBalance,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(eq(studentsTable.status, "active"));

  const ids = students.map(s => s.id);
  const { payMap, attMap } = await calcBalances(ids);

  const upcoming = students
    .map(s => {
      const monthlyFee = s.customMonthlyFee ? parseFloat(s.customMonthlyFee as string) : parseFloat(s.courseMonthlyFee as string || "0");
      const avgDays = (s.weeklyDays ?? 5) === 3 ? 12 : 20;
      const dailyRate = monthlyFee / avgDays;
      const openingBalance = parseFloat(s.openingBalance as string || "0");
      const balance = openingBalance + (payMap.get(s.id) ?? 0) - (attMap.get(s.id) ?? 0) * dailyRate;
      return { studentId: s.id, fullName: s.fullName, courseName: s.courseName || "", shift: s.shift, debt: balance < 0 ? Math.abs(balance) : 0 };
    })
    .filter(s => s.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 20);

  return res.json(upcoming);
});

export default router;
