import { pgTable, serial, integer, numeric, varchar, date, timestamp } from "drizzle-orm/pg-core";
import { studentsTable } from "./students";

export const studentPeriodsTable = pgTable("student_periods", {
  id: serial("id").primaryKey(),
  studentId: integer("student_id").references(() => studentsTable.id, { onDelete: "cascade" }).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),

  // Davomad statistikasi
  attendancePresentCount: integer("attendance_present_count").notNull().default(0),
  attendanceExcusedCount: integer("attendance_excused_count").notNull().default(0),
  attendanceAbsentCount: integer("attendance_absent_count").notNull().default(0),
  totalSessions: integer("total_sessions").notNull().default(0),   // kelgan kunlar soni
  totalHours: numeric("total_hours", { precision: 8, scale: 2 }).notNull().default("0"), // kelgan soatlar (session × 2h)

  // To'lov hisob-kitobi (kredit tizimi)
  basePaymentAmount: numeric("base_payment_amount", { precision: 12, scale: 2 }).notNull().default("0"),     // asosiy oylik to'lov
  previousDebtAmount: numeric("previous_debt_amount", { precision: 12, scale: 2 }).notNull().default("0"),   // oldingi oydagi qarz
  previousCreditAmount: numeric("previous_credit_amount", { precision: 12, scale: 2 }).notNull().default("0"), // oldingi oydagi ortiqcha to'lov
  requiredPaymentAmount: numeric("required_payment_amount", { precision: 12, scale: 2 }).notNull().default("0"), // jami to'lanishi kerak = base + prevDebt - prevCredit
  paidAmount: numeric("paid_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  debtAmount: numeric("debt_amount", { precision: 12, scale: 2 }).notNull().default("0"),     // qarz = max(0, required - paid)
  creditAmount: numeric("credit_amount", { precision: 12, scale: 2 }).notNull().default("0"), // ortiqcha = max(0, paid - required)

  paymentStatus: varchar("payment_status", { length: 50 }).notNull().default("To'lanmagan"),
  status: varchar("status", { length: 50 }).notNull().default("Aktiv"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type StudentPeriod = typeof studentPeriodsTable.$inferSelect;
