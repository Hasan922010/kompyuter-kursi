import { pgTable, serial, varchar, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { teachersTable } from "./teachers";
import { coursesTable } from "./courses";

export const groupsTable = pgTable("groups", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  teacherId: integer("teacher_id").references(() => teachersTable.id).notNull(),
  courseId: integer("course_id").references(() => coursesTable.id).notNull(),
  shift: varchar("shift", { length: 50 }).notNull(),
  scheduleDays: varchar("schedule_days", { length: 20 }).notNull().default("1,2,3,4,5"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGroupSchema = createInsertSchema(groupsTable).omit({ id: true, createdAt: true });
export type InsertGroup = z.infer<typeof insertGroupSchema>;
export type Group = typeof groupsTable.$inferSelect;
