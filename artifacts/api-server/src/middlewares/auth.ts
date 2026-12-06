import type { Request, Response, NextFunction } from "express";
import { db, usersTable, permissionsTable, studentsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";

export interface AuthUser {
  id: number;
  username: string;
  role: string;
  status: string;
  teacherId: number | null;
}

export type PermissionAction =
  | "canView"
  | "canCreate"
  | "canUpdate"
  | "canDelete"
  | "canPrint"
  | "canExport";

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const userId = (req.session as { userId?: number } | undefined)?.userId;
  if (!userId) {
    return res.status(401).json({ error: "Kirish talab etiladi. Iltimos tizimga kiring." });
  }
  if (!req.authUser) {
    const [user] = await db
      .select({
        id: usersTable.id,
        username: usersTable.username,
        role: usersTable.role,
        status: usersTable.status,
        teacherId: usersTable.teacherId,
      })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (!user || user.status !== "active") {
      return res.status(401).json({ error: "Sessiya yaroqsiz yoki foydalanuvchi faol emas." });
    }
    req.authUser = user;
  }
  return next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ error: "Kirish talab etiladi." });
  }
  if (req.authUser.role !== "admin") {
    return res.status(403).json({ error: "Bu amal faqat administrator uchun." });
  }
  return next();
}

export async function userHasPermission(
  user: AuthUser,
  module: string,
  action: PermissionAction,
): Promise<boolean> {
  if (user.role === "admin") return true;
  const [perm] = await db
    .select()
    .from(permissionsTable)
    .where(and(eq(permissionsTable.role, user.role), eq(permissionsTable.module, module)));
  return Boolean(perm?.[action]);
}

export function requirePermission(module: string, action: PermissionAction) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) return res.status(401).json({ error: "Kirish talab etiladi." });
    if (await userHasPermission(req.authUser, module, action)) return next();
    return res.status(403).json({ error: "Bu amal uchun ruxsatingiz yo'q." });
  };
}

export function requireAnyPermission(checks: Array<[string, PermissionAction]>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) return res.status(401).json({ error: "Kirish talab etiladi." });
    for (const [mod, act] of checks) {
      if (await userHasPermission(req.authUser, mod, act)) return next();
    }
    return res.status(403).json({ error: "Bu amal uchun ruxsatingiz yo'q." });
  };
}

/** For teacher role, forces queries to the teacher's own teacherId (-1 if unlinked). */
export function resolveScopedTeacherId(
  user: AuthUser | undefined,
  requestedTeacherId: number | undefined,
): number | undefined {
  if (user?.role === "teacher") {
    return user.teacherId ?? -1;
  }
  return requestedTeacherId;
}

/** Checks that a teacher can only access students assigned to them. */
export async function canAccessStudent(
  user: AuthUser | undefined,
  studentId: number,
): Promise<boolean> {
  if (!user) return false;
  if (user.role !== "teacher") return true;
  if (!user.teacherId) return false;
  const [row] = await db
    .select({ teacherId: studentsTable.teacherId })
    .from(studentsTable)
    .where(eq(studentsTable.id, studentId));
  return row?.teacherId === user.teacherId;
}
