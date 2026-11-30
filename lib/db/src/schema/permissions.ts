import { pgTable, serial, varchar, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const permissionsTable = pgTable("permissions", {
  id: serial("id").primaryKey(),
  role: varchar("role", { length: 50 }).notNull(),
  module: varchar("module", { length: 100 }).notNull(),
  canView: boolean("can_view").notNull().default(false),
  canCreate: boolean("can_create").notNull().default(false),
  canUpdate: boolean("can_update").notNull().default(false),
  canDelete: boolean("can_delete").notNull().default(false),
  canPrint: boolean("can_print").notNull().default(false),
  canExport: boolean("can_export").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertPermissionSchema = createInsertSchema(permissionsTable).omit({ id: true, createdAt: true });
export type InsertPermission = z.infer<typeof insertPermissionSchema>;
export type Permission = typeof permissionsTable.$inferSelect;

export const MODULES = [
  "dashboard", "kurslar", "oqituvchilar", "oquvchilar",
  "davomad", "tolovlar", "xarajatlar", "hisobotlar",
  "sertifikatlar", "sozlanmalar", "foydalanuvchilar"
] as const;

export type Module = typeof MODULES[number];
