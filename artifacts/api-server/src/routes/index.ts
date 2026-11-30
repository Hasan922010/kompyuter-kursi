import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import dashboardRouter from "./dashboard";
import coursesRouter from "./courses";
import teachersRouter from "./teachers";
import studentsRouter from "./students";
import attendanceRouter from "./attendance";
import paymentsRouter from "./payments";
import expensesRouter from "./expenses";
import reportsRouter from "./reports";
import certificatesRouter from "./certificates";
import settingsRouter from "./settings";
import uploadRouter from "./upload";
import storageRouter from "./storage";
import usersRouter from "./users";
import permissionsRouter from "./permissions";
import groupsRouter from "./groups";
import examsRouter from "./exams";
import periodsRouter from "./periods";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const userId = (req.session as any)?.userId;
  if (!userId) { res.status(401).json({ error: "Kirish talab etiladi. Iltimos tizimga kiring." }); return; }
  return next();
}

const router: IRouter = Router();

router.use(healthRouter);
router.use("/auth", authRouter);
router.use("/settings", settingsRouter);
router.use("/dashboard", dashboardRouter);
router.use("/courses", coursesRouter);
router.use("/teachers", teachersRouter);
router.use("/students", studentsRouter);
router.use("/attendance", attendanceRouter);
router.use("/payments", paymentsRouter);
router.use("/expenses", expensesRouter);
router.use("/reports", reportsRouter);
router.use("/certificates", certificatesRouter);
router.use("/upload", requireAuth, uploadRouter);
router.use(storageRouter);
router.use("/users", requireAuth, usersRouter);
router.use("/permissions", requireAuth, permissionsRouter);
router.use("/groups", requireAuth, groupsRouter);
router.use("/exams", requireAuth, examsRouter);
router.use("/periods", periodsRouter);

export default router;
