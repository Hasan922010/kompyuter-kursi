import { Router } from "express";
import { db } from "@workspace/db";
import { permissionsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";

const router = Router();

router.get("/", async (req, res) => {
  const role = req.query.role as string | undefined;
  const conditions = [];
  if (role) conditions.push(eq(permissionsTable.role, role));
  const where = conditions.length ? and(...conditions) : undefined;
  const permissions = await db.select().from(permissionsTable).where(where);
  return res.json(permissions);
});

router.put("/:role/:module", async (req, res) => {
  const { role, module } = req.params;
  const { canView, canCreate, canUpdate, canDelete, canPrint, canExport } = req.body;

  const existing = await db.select().from(permissionsTable)
    .where(and(eq(permissionsTable.role, role), eq(permissionsTable.module, module)));

  if (existing.length > 0) {
    const [updated] = await db.update(permissionsTable).set({
      canView: !!canView, canCreate: !!canCreate, canUpdate: !!canUpdate,
      canDelete: !!canDelete, canPrint: !!canPrint, canExport: !!canExport,
    }).where(and(eq(permissionsTable.role, role), eq(permissionsTable.module, module))).returning();
    return res.json(updated);
  } else {
    const [created] = await db.insert(permissionsTable).values({
      role, module, canView: !!canView, canCreate: !!canCreate, canUpdate: !!canUpdate,
      canDelete: !!canDelete, canPrint: !!canPrint, canExport: !!canExport,
    }).returning();
    return res.json(created);
  }
});

export default router;
