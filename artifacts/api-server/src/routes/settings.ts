import { Router } from "express";
import { db } from "@workspace/db";
import { settingsTable } from "@workspace/db";
import { UpdateSettingsBody } from "@workspace/api-zod";
import { eq } from "drizzle-orm";
import { requireAdmin } from "../middlewares/auth";

const router = Router();

async function getOrCreateSettings() {
  const existing = await db.select().from(settingsTable);
  if (existing.length > 0) return existing[0];
  const [created] = await db.insert(settingsTable).values({}).returning();
  return created;
}

function settingsToResponse(s: typeof settingsTable.$inferSelect) {
  return {
    appName: s.appName ?? "Kompyuter Markazi",
    organizationName: s.organizationName,
    logoUrl: s.logoUrl ?? undefined,
    bannerUrl: s.bannerUrl ?? undefined,
    primaryColor: s.primaryColor ?? undefined,
    backgroundColor: s.backgroundColor ?? undefined,
    shifts: (s.shifts as string[]) || ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"],
    sidebarBgColor: s.sidebarBgColor ?? undefined,
    sidebarTextColor: s.sidebarTextColor ?? undefined,
    sidebarActiveBgColor: s.sidebarActiveBgColor ?? undefined,
    sidebarActiveTextColor: s.sidebarActiveTextColor ?? undefined,
    sidebarHoverBgColor: s.sidebarHoverBgColor ?? undefined,
    sidebarHoverTextColor: s.sidebarHoverTextColor ?? undefined,
    sidebarIconColor: s.sidebarIconColor ?? undefined,
    sidebarBorderColor: s.sidebarBorderColor ?? undefined,
    diplomaTemplateUrl: s.diplomaTemplateUrl ?? undefined,
    certificateTemplateUrl: s.certificateTemplateUrl ?? undefined,
    certPrefix: s.certPrefix ?? "CERT",
    certCounter: s.certCounter ?? 1,
    diplomaPrefix: s.diplomaPrefix ?? "DIP",
    diplomaCounter: s.diplomaCounter ?? 1,
    certNumberLength: s.certNumberLength ?? 4,
    taxId: s.taxId ?? undefined,
    address: s.address ?? undefined,
    accountingLockDays: s.accountingLockDays ?? 30,
  };
}

router.get("/", async (req, res) => {
  const settings = await getOrCreateSettings();
  return res.json(settingsToResponse(settings));
});

router.put("/", requireAdmin, async (req, res) => {
  const parsed = UpdateSettingsBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });

  const existing = await getOrCreateSettings();

  const [updated] = await db
    .update(settingsTable)
    .set({
      appName: parsed.data.appName ?? existing.appName,
      organizationName: parsed.data.organizationName ?? existing.organizationName,
      logoUrl: parsed.data.logoUrl ?? existing.logoUrl,
      bannerUrl: parsed.data.bannerUrl ?? existing.bannerUrl,
      primaryColor: parsed.data.primaryColor ?? existing.primaryColor,
      backgroundColor: parsed.data.backgroundColor ?? existing.backgroundColor,
      shifts: parsed.data.shifts ?? (existing.shifts as string[]),
      sidebarBgColor: parsed.data.sidebarBgColor ?? existing.sidebarBgColor,
      sidebarTextColor: parsed.data.sidebarTextColor ?? existing.sidebarTextColor,
      sidebarActiveBgColor: parsed.data.sidebarActiveBgColor ?? existing.sidebarActiveBgColor,
      sidebarActiveTextColor: parsed.data.sidebarActiveTextColor ?? existing.sidebarActiveTextColor,
      sidebarHoverBgColor: parsed.data.sidebarHoverBgColor ?? existing.sidebarHoverBgColor,
      sidebarHoverTextColor: parsed.data.sidebarHoverTextColor ?? existing.sidebarHoverTextColor,
      sidebarIconColor: parsed.data.sidebarIconColor ?? existing.sidebarIconColor,
      sidebarBorderColor: parsed.data.sidebarBorderColor ?? existing.sidebarBorderColor,
      diplomaTemplateUrl: parsed.data.diplomaTemplateUrl ?? existing.diplomaTemplateUrl,
      certificateTemplateUrl: parsed.data.certificateTemplateUrl ?? existing.certificateTemplateUrl,
      certPrefix: parsed.data.certPrefix ?? existing.certPrefix,
      certCounter: parsed.data.certCounter ?? existing.certCounter,
      diplomaPrefix: parsed.data.diplomaPrefix ?? existing.diplomaPrefix,
      diplomaCounter: parsed.data.diplomaCounter ?? existing.diplomaCounter,
      certNumberLength: parsed.data.certNumberLength ?? existing.certNumberLength,
      taxId: typeof req.body.taxId === "string" ? req.body.taxId.trim() || null : existing.taxId,
      address: typeof req.body.address === "string" ? req.body.address.trim() || null : existing.address,
      accountingLockDays:
        typeof req.body.accountingLockDays === "number" && req.body.accountingLockDays >= 0
          ? Math.floor(req.body.accountingLockDays)
          : existing.accountingLockDays,
    })
    .where(eq(settingsTable.id, existing.id))
    .returning();

  return res.json(settingsToResponse(updated));
});

export default router;
