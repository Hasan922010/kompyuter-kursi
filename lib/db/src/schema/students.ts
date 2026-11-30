import { pgTable, serial, varchar, integer, numeric, timestamp, date, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { teachersTable } from "./teachers";
import { coursesTable } from "./courses";

export const studentsTable = pgTable("students", {
  id: serial("id").primaryKey(),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  birthDate: date("birth_date").notNull(),
  phone: varchar("phone", { length: 50 }).notNull(),
  extraPhone: varchar("extra_phone", { length: 50 }),
  startDate: date("start_date").notNull(),
  courseId: integer("course_id").references(() => coursesTable.id).notNull(),
  teacherId: integer("teacher_id").references(() => teachersTable.id).notNull(),
  shift: varchar("shift", { length: 50 }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  debt: numeric("debt", { precision: 12, scale: 2 }).notNull().default("0"),
  attendanceDays: integer("attendance_days").notNull().default(0),
  weeklyDays: integer("weekly_days").notNull().default(5),
  scheduleDays: varchar("schedule_days", { length: 20 }).notNull().default("1,2,3,4,5"),
  documentUrl: text("document_url"),
  customMonthlyFee: numeric("custom_monthly_fee", { precision: 12, scale: 2 }),
  openingBalance: numeric("opening_balance", { precision: 12, scale: 2 }).notNull().default("0"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertStudentSchema = createInsertSchema(studentsTable).omit({ id: true, createdAt: true, attendanceDays: true });
export type InsertStudent = z.infer<typeof insertStudentSchema>;
export type Student = typeof studentsTable.$inferSelect;
