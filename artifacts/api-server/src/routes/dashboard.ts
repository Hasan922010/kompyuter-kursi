import { Router } from "express";
import { db } from "@workspace/db";
import { studentsTable, paymentsTable, expensesTable, coursesTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { computeStudentBalance, fetchStudentBalances } from "../lib/billing";

const router = Router();

router.get("/stats", async (_req, res) => {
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
  const activeList = allStudents.filter(s => s.status === "active");
  const activeStudents = activeList.length;
  const graduates = allStudents.filter(s => s.status === "graduated").length;

  const { paymentMap, presentMap } = await fetchStudentBalances(activeList.map(s => s.id));

  let debtors = 0;
  for (const s of activeList) {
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
    if (netDebt > 0) debtors++;
  }

  const [payments, expenses] = await Promise.all([
    db.select({ total: sql<string>`coalesce(sum(amount), 0)` }).from(paymentsTable).where(eq(paymentsTable.status, "active")),
    db.select({ total: sql<string>`coalesce(sum(amount), 0)` }).from(expensesTable).where(eq(expensesTable.status, "active")),
  ]);

  const totalPayments = parseFloat(payments[0]?.total || "0");
  const totalExpenses = parseFloat(expenses[0]?.total || "0");

  return res.json({
    totalStudents,
    activeStudents,
    totalPayments,
    totalExpenses,
    netProfit: totalPayments - totalExpenses,
    graduates,
    debtors,
  });
});

router.get("/upcoming-payments", async (_req, res) => {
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

  const { paymentMap, presentMap } = await fetchStudentBalances(students.map(s => s.id));

  const upcoming = students
    .map(s => {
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
        studentId: s.id,
        fullName: s.fullName,
        courseName: s.courseName || "",
        shift: s.shift,
        debt: netDebt,
      };
    })
    .filter(s => s.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 20);

  return res.json(upcoming);
});

export default router;
