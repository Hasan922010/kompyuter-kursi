import { db, paymentsTable, attendanceTable } from "@workspace/db";
import { eq, and, inArray, sql } from "drizzle-orm";

export * from "./billing-math";

export async function fetchStudentBalances(studentIds: number[]) {
  const paymentMap = new Map<number, number>();
  const presentMap = new Map<number, number>();
  if (studentIds.length === 0) return { paymentMap, presentMap };

  const [payRows, attRows] = await Promise.all([
    db
      .select({
        studentId: paymentsTable.studentId,
        totalPaid: sql<string>`COALESCE(SUM(${paymentsTable.amount}), 0)::text`,
      })
      .from(paymentsTable)
      .where(and(inArray(paymentsTable.studentId, studentIds), eq(paymentsTable.status, "active")))
      .groupBy(paymentsTable.studentId),
    db
      .select({
        studentId: attendanceTable.studentId,
        presentDays: sql<number>`COUNT(*)::int`,
      })
      .from(attendanceTable)
      .where(and(inArray(attendanceTable.studentId, studentIds), eq(attendanceTable.status, "present")))
      .groupBy(attendanceTable.studentId),
  ]);

  for (const r of payRows) paymentMap.set(r.studentId, parseFloat(r.totalPaid) || 0);
  for (const r of attRows) presentMap.set(r.studentId, r.presentDays || 0);
  return { paymentMap, presentMap };
}
