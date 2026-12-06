import pg from "pg";
import bcrypt from "bcryptjs";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set.");
}

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const MODULES = [
  "dashboard", "kurslar", "oqituvchilar", "oquvchilar",
  "davomad", "tolovlar", "xarajatlar", "hisobotlar",
  "sertifikatlar", "sozlanmalar", "foydalanuvchilar"
];

const OPERATOR_MODULES = ["dashboard", "oquvchilar", "davomad", "tolovlar", "hisobotlar", "sertifikatlar"];
const OPERATOR_WRITE = ["oquvchilar", "davomad", "tolovlar"];
const TEACHER_MODULES = ["davomad", "oquvchilar"];

async function main() {
  const client = await pool.connect();
  try {
    // Hash admin password if needed
    const { rows: users } = await client.query("SELECT * FROM users WHERE username = $1", ["admin"]);
    if (users.length > 0) {
      const admin = users[0];
      if (!admin.password.startsWith("$2")) {
        const hashed = await bcrypt.hash(admin.password, 10);
        await client.query("UPDATE users SET password = $1, status = 'active' WHERE id = $2", [hashed, admin.id]);
        console.log("Admin password hashed");
      } else {
        console.log("Admin password already hashed");
      }
    } else {
      const hashed = await bcrypt.hash(process.env.ADMIN_PASSWORD || "admin123", 10);
      await client.query(
        "INSERT INTO users (username, password, full_name, role, status) VALUES ($1, $2, $3, $4, $5)",
        ["admin", hashed, "Administrator", "admin", "active"]
      );
      console.log("Admin user created");
    }

    // Seed permissions
    const { rows: existing } = await client.query("SELECT role, module FROM permissions");
    const existingSet = new Set(existing.map((r: any) => `${r.role}:${r.module}`));

    for (const role of ["admin", "operator", "teacher"]) {
      for (const mod of MODULES) {
        if (existingSet.has(`${role}:${mod}`)) continue;
        const isAdmin = role === "admin";
        const isOperator = role === "operator";
        const isTeacher = role === "teacher";

        const canView = isAdmin || (isOperator && OPERATOR_MODULES.includes(mod)) || (isTeacher && TEACHER_MODULES.includes(mod));
        const canCreate = isAdmin || (isOperator && OPERATOR_WRITE.includes(mod));
        const canUpdate = isAdmin || (isOperator && OPERATOR_WRITE.includes(mod));
        const canDelete = isAdmin || (isOperator && OPERATOR_WRITE.includes(mod));
        const canPrint = isAdmin || (isOperator && ["tolovlar", "hisobotlar", "sertifikatlar"].includes(mod));
        const canExport = isAdmin || (isOperator && ["hisobotlar"].includes(mod));

        await client.query(
          `INSERT INTO permissions (role, module, can_view, can_create, can_update, can_delete, can_print, can_export)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [role, mod, canView, canCreate, canUpdate, canDelete, canPrint, canExport]
        );
      }
    }
    console.log("Permissions seeded");
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
