import { Router } from "express";
import { db } from "@workspace/db";
import { certificatesTable, studentsTable, coursesTable, settingsTable } from "@workspace/db";
import { eq, or, sql } from "drizzle-orm";
import { CreateCertificateBody } from "@workspace/api-zod";

const router = Router();

function calculateAge(birthDate: string): number {
  const birth = new Date(birthDate);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age;
}

function calculateMonths(startDate: string): number {
  const start = new Date(startDate);
  const now = new Date();
  return (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
}

function determineEligibility(
  birthDate: string,
  startDate: string,
  attendanceDays: number
): { certificateType: "diploma" | "certificate" | null; reason: string } {
  const age = calculateAge(birthDate);
  const months = calculateMonths(startDate);
  const days = attendanceDays;

  if (months >= 3 && days >= 60) {
    if (age > 14) {
      return { certificateType: "diploma", reason: "14 yoshdan yuqori, 60+ kun davomad, 3+ oy — Diplom" };
    } else {
      return { certificateType: "certificate", reason: "14 yosh yoki kichik, 60+ kun davomad, 3+ oy — Sertifikat" };
    }
  }

  if (months >= 2 && days >= 40) {
    return { certificateType: "certificate", reason: `2+ oy va ${days} kun davomad — Sertifikat` };
  }

  return { certificateType: null, reason: `Davomad yetarli emas (${days} kun, ${months} oy)` };
}

router.get("/eligible", async (req, res) => {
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
    const age = calculateAge(s.birthDate);
    const months = calculateMonths(s.startDate);
    const { certificateType, reason } = determineEligibility(s.birthDate, s.startDate, s.attendanceDays);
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

router.get("/", async (req, res) => {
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
    .leftJoin(coursesTable, eq(studentsTable.courseId, coursesTable.id));

  return res.json(certs.map(c => ({
    ...c,
    studentName: c.studentName || "",
    courseName: c.courseName || "",
    certificateType: c.certificateType as "certificate" | "diploma",
  })));
});

router.post("/", async (req, res) => {
  const parsed = CreateCertificateBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  const { studentIds, issuedDate } = parsed.data;

  const settingsRows = await db.select().from(settingsTable);
  const settings = settingsRows[0];
  const certPrefix = settings?.certPrefix ?? "CERT";
  const diplomaPrefix = settings?.diplomaPrefix ?? "DIP";
  const numLen = settings?.certNumberLength ?? 4;
  let certCounter = settings?.certCounter ?? 1;
  let diplomaCounter = settings?.diplomaCounter ?? 1;

  const created = [];
  for (const studentId of studentIds) {
    const [student] = await db
      .select({ attendanceDays: studentsTable.attendanceDays, startDate: studentsTable.startDate, birthDate: studentsTable.birthDate })
      .from(studentsTable)
      .where(eq(studentsTable.id, studentId));

    if (!student) continue;

    const { certificateType } = determineEligibility(student.birthDate, student.startDate, student.attendanceDays);
    const certType = certificateType || "certificate";

    let certNumber: string;
    if (certType === "diploma") {
      const num = String(diplomaCounter).padStart(numLen, "0");
      certNumber = `${diplomaPrefix}-${num}`;
      diplomaCounter++;
    } else {
      const num = String(certCounter).padStart(numLen, "0");
      certNumber = `${certPrefix}-${num}`;
      certCounter++;
    }

    const [cert] = await db
      .insert(certificatesTable)
      .values({
        studentId,
        certificateType: certType,
        issuedDate: issuedDate as unknown as string,
        certificateNumber: certNumber,
      })
      .returning();
    created.push(cert);

    await db.update(studentsTable)
      .set({ status: "graduated" })
      .where(eq(studentsTable.id, studentId));
  }

  if (settings) {
    await db.update(settingsTable).set({
      certCounter,
      diplomaCounter,
    }).where(eq(settingsTable.id, settings.id));
  }

  return res.status(201).json(created[0] || {});
});

router.delete("/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.status(400).json({ error: "Noto'g'ri ID" });
  await db.delete(certificatesTable).where(eq(certificatesTable.id, id));
  return res.json({ success: true });
});

export default router;
