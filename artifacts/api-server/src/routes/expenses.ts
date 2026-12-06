import { Router } from "express";
import { db } from "@workspace/db";
import { expensesTable } from "@workspace/db";
import { eq, gte, lte, and, sql, desc } from "drizzle-orm";
import { CreateExpenseBody, GetExpensesQueryParams } from "@workspace/api-zod";
import { requirePermission } from "../middlewares/auth";

const router = Router();

router.get("/", requirePermission("xarajatlar", "canView"), async (req, res) => {
  const query = GetExpensesQueryParams.safeParse(req.query);
  const page = query.success ? (query.data.page ?? 1) : 1;
  const limit = query.success ? (query.data.limit ?? 20) : 20;
  const startDate = query.success ? query.data.startDate : undefined;
  const endDate = query.success ? query.data.endDate : undefined;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (startDate) conditions.push(gte(expensesTable.date, startDate as unknown as string));
  if (endDate) conditions.push(lte(expensesTable.date, endDate as unknown as string));
  const where = conditions.length ? and(...conditions) : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(expensesTable)
    .where(where);
  const total = countResult.count;

  const expenses = await db.select().from(expensesTable).where(where).orderBy(desc(expensesTable.id)).limit(limit).offset(offset);

  const data = expenses.map(e => ({ ...e, amount: parseFloat(e.amount as string) }));
  return res.json({ data, total, page, totalPages: Math.ceil(total / limit) });
});

router.post("/", requirePermission("xarajatlar", "canCreate"), async (req, res) => {
  const parsed = CreateExpenseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, amount, date, note } = parsed.data;
  const [expense] = await db
    .insert(expensesTable)
    .values({ name, amount: String(amount), date: date as unknown as string, note: note ?? null })
    .returning();
  return res.status(201).json({ ...expense, amount: parseFloat(expense.amount as string) });
});

router.put("/:id", requirePermission("xarajatlar", "canUpdate"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  const parsed = CreateExpenseBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { name, amount, date, note } = parsed.data;
  const [updated] = await db
    .update(expensesTable)
    .set({ name, amount: String(amount), date: date as unknown as string, note: note ?? null })
    .where(eq(expensesTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Xarajat topilmadi" });
  return res.json({ ...updated, amount: parseFloat(updated.amount as string) });
});

router.delete("/:id", requirePermission("xarajatlar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await db.delete(expensesTable).where(eq(expensesTable.id, id));
  return res.status(204).send();
});

export default router;
