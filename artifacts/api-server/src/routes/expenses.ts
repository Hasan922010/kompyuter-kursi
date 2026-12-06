import { Router } from "express";
import { db } from "@workspace/db";
import { expensesTable, settingsTable } from "@workspace/db";
import { eq, gte, lte, and, sql, desc } from "drizzle-orm";
import { CreateExpenseBody, GetExpensesQueryParams } from "@workspace/api-zod";
import { isPeriodLocked, normalizeDateInput } from "../lib/billing";
import { requirePermission } from "../middlewares/auth";

const router = Router();
const VALID_EXPENSE_PAYMENT_TYPES = new Set(["cash", "card", "bank"]);

router.get("/", requirePermission("xarajatlar", "canView"), async (req, res) => {
  const query = GetExpensesQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const startDate = query.success ? query.data.startDate : undefined;
  const endDate = query.success ? query.data.endDate : undefined;
  const includeCancelled = req.query.includeCancelled === "true";
  const offset = (page - 1) * limit;

  const conditions = [];
  if (!includeCancelled) conditions.push(eq(expensesTable.status, "active"));
  if (startDate) conditions.push(gte(expensesTable.date, startDate as unknown as string));
  if (endDate) conditions.push(lte(expensesTable.date, endDate as unknown as string));
  const where = conditions.length ? and(...conditions) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(expensesTable)
    .where(where);
  const total = countResult.count;

  const expenses = await db
    .select()
    .from(expensesTable)
    .where(where)
    .orderBy(desc(expensesTable.id))
    .limit(limit)
    .offset(offset);

  const data = expenses.map(e => ({ ...e, amount: parseFloat(e.amount as string) }));
  return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
});

router.post("/", requirePermission("xarajatlar", "canCreate"), async (req, res) => {
  const parsed = CreateExpenseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, amount, date, note } = parsed.data;

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "Xarajat summasi 0 dan katta bo'lishi kerak" });
  }

  const category =
    typeof req.body.category === "string" && req.body.category.trim()
      ? req.body.category.trim().slice(0, 100)
      : "Boshqa";
  const paymentType = VALID_EXPENSE_PAYMENT_TYPES.has(req.body.paymentType) ? req.body.paymentType : "cash";

  const [expense] = await db
    .insert(expensesTable)
    .values({
      name,
      category,
      paymentType,
      amount: String(amount),
      date: normalizeDateInput(date as Date | string),
      note: note ?? null,
      status: "active",
      createdBy: req.authUser?.username ?? null,
    })
    .returning();
  return res.status(201).json({ ...expense, amount: parseFloat(expense.amount as string) });
});

router.put("/:id", requirePermission("xarajatlar", "canUpdate"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const parsed = CreateExpenseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, amount, date, note } = parsed.data;

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "Xarajat summasi 0 dan katta bo'lishi kerak" });
  }

  const [existing] = await db.select().from(expensesTable).where(eq(expensesTable.id, id));
  if (!existing) return res.status(404).json({ error: "Xarajat topilmadi" });
  if (existing.status === "cancelled") {
    return res.status(409).json({ error: "Bekor qilingan xarajatni tahrirlab bo'lmaydi" });
  }

  const [settings] = await db.select({ lockDays: settingsTable.accountingLockDays }).from(settingsTable).limit(1);
  const lockDays = settings?.lockDays ?? 30;
  if (isPeriodLocked(existing.date, lockDays)) {
    return res.status(403).json({ error: `Yopilgan davrdagi (${lockDays} kundan eski) xarajatni tahrirlab bo'lmaydi` });
  }

  const category =
    typeof req.body.category === "string" && req.body.category.trim()
      ? req.body.category.trim().slice(0, 100)
      : existing.category;
  const paymentType = VALID_EXPENSE_PAYMENT_TYPES.has(req.body.paymentType)
    ? req.body.paymentType
    : existing.paymentType;

  const [updated] = await db
    .update(expensesTable)
    .set({
      name,
      category,
      paymentType,
      amount: String(amount),
      date: normalizeDateInput(date as Date | string),
      note: note ?? null,
    })
    .where(eq(expensesTable.id, id))
    .returning();
  return res.json({ ...updated, amount: parseFloat(updated.amount as string) });
});

// Soft-cancel expense to preserve accounting audit trail
router.delete("/:id", requirePermission("xarajatlar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });

  const [existing] = await db.select().from(expensesTable).where(eq(expensesTable.id, id));
  if (!existing) return res.status(404).json({ error: "Xarajat topilmadi" });
  if (existing.status === "cancelled") return res.status(409).json({ error: "Xarajat allaqachon bekor qilingan" });

  const [settings] = await db.select({ lockDays: settingsTable.accountingLockDays }).from(settingsTable).limit(1);
  const lockDays = settings?.lockDays ?? 30;
  if (isPeriodLocked(existing.date, lockDays)) {
    return res.status(403).json({ error: `Yopilgan davrdagi (${lockDays} kundan eski) xarajatni bekor qilib bo'lmaydi` });
  }

  const cancelReason =
    typeof req.body?.reason === "string" && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 500)
      : "Bekor qilindi";

  await db
    .update(expensesTable)
    .set({
      status: "cancelled",
      cancelledAt: new Date(),
      cancelledBy: req.authUser?.username ?? null,
      cancelReason,
    })
    .where(eq(expensesTable.id, id));
  return res.status(204).send();
});

export default router;
