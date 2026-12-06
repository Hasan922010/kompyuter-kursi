import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, studentsTable, coursesTable, settingsTable } from "@workspace/db";
import { eq, or, desc } from "drizzle-orm";
import { CreateCertificateBody } from "@workspace/api-zod";
import { determineCertificateEligibility, normalizeDateInput } from "../lib/billing";
import { requirePermission } from "../middlewares/auth";

const router = Router();

router.get("/eligible", requirePermission("sertifikatlar", "canView"), async (_req, res) => {
  const students = await db
    .select({
      studentId: studentsTable.id,
      fullName: studentsTable.fullName,
      courseName: coursesTable.name,
      attendanceDays: studentsTable.attendanceDays,
      startDate: studentsTable.startDate,
      birthDate: studentsTable.birthDate,
      status: studentsTable.status,
    })
    .from(studentsTable)
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .where(or(eq(studentsTable.status, "active"), eq(studentsTable.status, "graduated")));

  const result = students.map(s => {
    const { certificateType, reason, age, months } = determineCertificateEligibility(
      s.birthDate,
      s.startDate,
      s.attendanceDays,
    );
    return {
      studentId: s.studentId,
      fullName: s.fullName,
      courseName: s.courseName || "",
      attendanceDays: s.attendanceDays,
      months,
      startDate: s.startDate,
      birthDate: s.birthDate,
      age,
      status: s.status,
      certificateType,
      reason,
    };
  });

  return res.json(result);
});

router.get("/", requirePermission("sertifikatlar", "canView"), async (_req, res) => {
  const certs = await db
    .select({
      id: certificatesTable.id,
      studentId: certificatesTable.studentId,
      studentName: studentsTable.fullName,
      courseName: coursesTable.name,
      certificateType: certificatesTable.certificateType,
      issuedDate: certificatesTable.issuedDate,
      certificateNumber: certificatesTable.certificateNumber,
    })
    .from(certificatesTable)
    .leftJoin(studentsTable, eq(certificatesTable.studentId, studentsTable.id))
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id))
    .orderBy(desc(certificatesTable.id));

  return res.json(
    certs.map(c => ({
      ...c,
      studentName: c.studentName || "",
      courseName: c.courseName || "",
      certificateType: c.certificateType as "certificate" | "diploma",
    })),
  );
});

router.post("/", requirePermission("sertifikatlar", "canCreate"), async (req, res) => {
  const parsed = CreateCertificateBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { studentIds, issuedDate } = parsed.data;
  const issuedDateStr = normalizeDateInput(issuedDate as Date | string);

  const created = await db.transaction(async tx => {
    const settingsRows = await tx.select().from(settingsTable).for("update");
    const settings = settingsRows[0];
    const certPrefix = settings?.certPrefix ?? "CERT";
    const diplomaPrefix = settings?.diplomaPrefix ?? "DIP";
    const numLen = settings?.certNumberLength ?? 4;
    let certCounter = settings?.certCounter ?? 1;
    let diplomaCounter = settings?.diplomaCounter ?? 1;

    const inserted = [];
    for (const studentId of studentIds) {
      const [student] = await tx
        .select({
          attendanceDays: studentsTable.attendanceDays,
          startDate: studentsTable.startDate,
          birthDate: studentsTable.birthDate,
        })
        .from(studentsTable)
        .where(eq(studentsTable.id, studentId));
      if (!student) continue;

      const { certificateType } = determineCertificateEligibility(
        student.birthDate,
        student.startDate,
        student.attendanceDays,
      );
      const certType = certificateType || "certificate";

      let certNumber: string;
      if (certType === "diploma") {
        certNumber = `${diplomaPrefix}-${String(diplomaCounter).padStart(numLen, "0")}`;
        diplomaCounter++;
      } else {
        certNumber = `${certPrefix}-${String(certCounter).padStart(numLen, "0")}`;
        certCounter++;
      }

      const [cert] = await tx
        .insert(certificatesTable)
        .values({
          studentId,
          certificateType: certType,
          issuedDate: issuedDateStr,
          certificateNumber: certNumber,
        })
        .returning();
      inserted.push(cert);

      await tx.update(studentsTable).set({ status: "graduated" }).where(eq(studentsTable.id, studentId));
    }

    if (settings) {
      await tx
        .update(settingsTable)
        .set({ certCounter, diplomaCounter })
        .where(eq(settingsTable.id, settings.id));
    }
    return inserted;
  });

  return res.status(201).json(created[0] || {});
});

router.delete("/:id", requirePermission("sertifikatlar", "canDelete"), async (req, res) => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await db.delete(certificatesTable).where(eq(certificatesTable.id, id));
  return res.json({ success: true });
});

export default router;
