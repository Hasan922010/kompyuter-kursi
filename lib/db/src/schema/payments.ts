import { pgTable, serial, integer, varchar, numeric, date, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { studentsTable } from "./students";

export const paymentsTable = pgTable("payments", {
  id: serial("id").primaryKey(),
  studentId: integer("student_id").references(() => studentsTable.id).notNull(),
  periodId: integer("period_id"),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  paymentType: varchar("payment_type", { length: 50 }).notNull().default("cash"),
  date: date("date").notNull(),
  note: text("note"),
  receiptNumber: varchar("receipt_number", { length: 100 }).unique(),
  fiscalReceiptNumber: varchar("fiscal_receipt_number", { length: 100 }),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdBy: varchar("created_by", { length: 100 }),
  cancelledAt: timestamp("cancelled_at"),
  cancelledBy: varchar("cancelled_by", { length: 100 }),
  cancelReason: text("cancel_reason"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertPaymentSchema = createInsertSchema(paymentsTable).omit({ id: true, createdAt: true, receiptNumber: true });
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type Payment = typeof paymentsTable.$inferSelect;
