import { Router, type IRouter } from "express";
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
import usersRouter from "./users";
import permissionsRouter from "./permissions";
import groupsRouter from "./groups";
import examsRouter from "./exams";
import periodsRouter from "./periods";
import { requireAdmin, requireAnyPermission, requirePermission } from "../middlewares/auth";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/auth", authRouter);
router.use("/settings", settingsRouter);
router.use("/dashboard", requirePermission("dashboard", "canView"), dashboardRouter);
router.use("/courses", coursesRouter);
router.use("/teachers", teachersRouter);
router.use("/students", studentsRouter);
router.use("/attendance", attendanceRouter);
router.use("/payments", paymentsRouter);
router.use("/expenses", expensesRouter);
router.use("/reports", reportsRouter);
router.use("/certificates", certificatesRouter);
router.use(
  "/upload",
  requireAnyPermission([
    ["sozlanmalar", "canUpdate"],
    ["sertifikatlar", "canCreate"],
  ]),
  uploadRouter,
);
router.use("/users", requireAdmin, usersRouter);
router.use("/permissions", requireAdmin, permissionsRouter);
router.use("/groups", groupsRouter);
router.use("/exams", examsRouter);
router.use("/periods", periodsRouter);

export default router;
