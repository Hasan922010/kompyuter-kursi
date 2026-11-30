import { pgTable, serial, integer, varchar, text, timestamp } from "drizzle-orm/pg-core";
import { studentsTable } from "./students";

export const studentHistoryTable = pgTable("student_history", {
  id: serial("id").primaryKey(),
  studentId: integer("student_id").references(() => studentsTable.id, { onDelete: "cascade" }).notNull(),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
  changedBy: varchar("changed_by", { length: 100 }).default("admin"),
  field: varchar("field", { length: 100 }).notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  note: text("note"),
});

export type StudentHistory = typeof studentHistoryTable.$inferSelect;
