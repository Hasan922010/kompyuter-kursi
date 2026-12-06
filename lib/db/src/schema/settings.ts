import { pgTable, serial, varchar, text, jsonb, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const settingsTable = pgTable("settings", {
  id: serial("id").primaryKey(),
  appName: varchar("app_name", { length: 255 }).default("Kompyuter Markazi"),
  organizationName: varchar("organization_name", { length: 255 }).notNull().default("Kompyuter O'quv Markazi"),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  primaryColor: varchar("primary_color", { length: 50 }),
  backgroundColor: varchar("background_color", { length: 50 }),
  shifts: jsonb("shifts").$type<string[]>().default(["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"]),
  sidebarBgColor: varchar("sidebar_bg_color", { length: 50 }),
  sidebarTextColor: varchar("sidebar_text_color", { length: 50 }),
  sidebarActiveBgColor: varchar("sidebar_active_bg_color", { length: 50 }),
  sidebarActiveTextColor: varchar("sidebar_active_text_color", { length: 50 }),
  sidebarHoverBgColor: varchar("sidebar_hover_bg_color", { length: 50 }),
  sidebarHoverTextColor: varchar("sidebar_hover_text_color", { length: 50 }),
  sidebarIconColor: varchar("sidebar_icon_color", { length: 50 }),
  sidebarBorderColor: varchar("sidebar_border_color", { length: 50 }),
  diplomaTemplateUrl: text("diploma_template_url"),
  certificateTemplateUrl: text("certificate_template_url"),
  certPrefix: varchar("cert_prefix", { length: 50 }).default("CERT"),
  certCounter: integer("cert_counter").default(1),
  diplomaPrefix: varchar("diploma_prefix", { length: 50 }).default("DIP"),
  diplomaCounter: integer("diploma_counter").default(1),
  certNumberLength: integer("cert_number_length").default(4),
  taxId: varchar("tax_id", { length: 50 }),
  address: text("address"),
  accountingLockDays: integer("accounting_lock_days").default(30),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertSettingsSchema = createInsertSchema(settingsTable).omit({ id: true, updatedAt: true });
export type InsertSettings = z.infer<typeof insertSettingsSchema>;
export type Settings = typeof settingsTable.$inferSelect;
