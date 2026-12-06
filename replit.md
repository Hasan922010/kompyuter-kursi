# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## CRM Application — Kompyuter O'quv Markazi

Full-featured Computer Learning Center CRM in Uzbek language.

### Artifacts
- **Frontend**: `artifacts/crm` (React+Vite, port 22444, previewPath `/`)
- **Backend**: `artifacts/api-server` (Express, port 8080, previewPath `/api`)

### Admin Credentials
- Username: `admin`
- Password: set via `ADMIN_PASSWORD` env var on initial seed (change immediately after setup)

### Pages (All in Uzbek)
- `/login` — Login page
- `/dashboard` — Dashboard with statistics
- `/kurslar` — Courses management
- `/oqituvchilar` — Teachers management
- `/oquvchilar` — Students management
- `/davomad` — Attendance tracking
- `/tolovlar` — Payments management
- `/xarajatlar` — Expenses management
- `/hisobotlar` — Financial reports (+ Excel export buttons)
- `/sertifikatlar` — Diplomas & Certificates
- `/sozlanmalar` — Settings (General, Brend, Sidebar, Rollar, Foydalanuvchilar, Telegram tabs)
- `/guruhlar` — Groups management (CRUD, teacher+course+shift)
- `/imtihonlar` — Exams/Assessment (CRUD, score tracking, statistics)
- `/jadval` — Timetable visualization (grouped by teacher/shift)
- `/foydalanuvchilar` — User Management page (admin only, full CRUD)
- `/oquvchilar/:id` — Student Profile page (periods history, payments, attendance, exams history, progress analysis, change log)

### Important Notes
- **Port 22444** is registered in `.replit` for the CRM frontend — do NOT change this port or the workflow system will fail to detect it
- Session-based auth via `express-session` with `SESSION_SECRET` env var
- Login form uses `noValidate` + JS validation (NOT HTML5 required attributes) for Playwright compatibility
- After killing stale processes (from debugging), always restart with `fuser -k <port>/tcp` before restarting workflows

### DB Schema
Tables: `users`, `teachers`, `courses`, `students`, `attendance`, `payments`, `expenses`, `certificates`, `settings`, `permissions`, `groups`, `exams`, `student_periods`

- `users`: id, username, password_hash (bcrypt), full_name, role (admin/operator/teacher), phone, status (active/inactive), teacher_id, created_at, updated_at
- `teachers`: id, full_name, phone, specialty, status, user_id (linked login), start_date, note, created_at, updated_at
- `permissions`: id, role, module, can_view, can_create, can_update, can_delete, can_print, can_export, created_at
- Settings table columns: `app_name` (UI name), `organization_name` (formal), `logo_url`, `banner_url`, `primary_color`, `background_color`, `shifts` (jsonb), sidebar color columns (`sidebar_bg_color`, `sidebar_text_color`, `sidebar_active_bg_color`, `sidebar_active_text_color`, `sidebar_hover_bg_color`, `sidebar_hover_text_color`, `sidebar_icon_color`, `sidebar_border_color`)

### Seeded Data
- 4 courses (Web dasturlash, Python, Grafik dizayn, Kompyuter savodxonligi)
- 3 teachers
- 6 students
- 4 payments, 4 expenses
- 1 settings record
- Admin user (`admin` - bcrypt hashed)
- Permissions for all 3 roles (admin=all, operator=limited, teacher=minimal)

### Auth & Security
- bcryptjs for password hashing (pure JS, no native binding needed)
- Auth endpoint returns user data + permissions array
- Inactive users blocked on login (status check in auth.ts)
- Session token: `session_<userId>` stored in localStorage as "token"

### Role-Based Access
- **Admin**: all modules + Foydalanuvchilar tab in Sozlanmalar
- **Operator**: dashboard, oquvchilar, davomad, tolovlar, hisobotlar, sertifikatlar (view+write)
- **Teacher**: davomad + oquvchilar (view only, filtered to own groups)
- `AuthContext.tsx` provides `can(module, action)` — admin always returns true, others check DB permissions
- AppLayout filters nav items based on `can(item.module, 'view')`

### O'quv Davri Kredit Tizimi (Student Periods Credit System)
- **DB Table**: `student_periods` — id, studentId, startDate, endDate, attendancePresentCount/ExcusedCount/AbsentCount, totalSessions, totalHours, basePaymentAmount, previousDebtAmount, previousCreditAmount, requiredPaymentAmount, paidAmount, debtAmount, creditAmount, paymentStatus, status
- **Kredit zanjiri**: `required = base + prev_debt - prev_credit`; `debt = max(0, required - paid)`; `credit = max(0, paid - required)`. Qarz va ortiqcha to'lov avtomatik keyingi oyga o'tadi.
- **Soat hisoblash**: har kelgan kun = 2 soat (HOURS_PER_SESSION = 2). `totalSessions` = present kunlar, `totalHours` = sessions × 2
- **GET /api/periods/student/:id** — davrlar ro'yxati (syncPeriods avtomatik chaqiriladi)
- **GET /api/reports/monthly-billing?month=YYYY-MM** — oylik hisob-kitob barcha o'quvchilar uchun
- **GET /api/reports/export/monthly-billing?month=YYYY-MM** — Excel eksport
- **Hisobotlar sahifasi**: yangi "Oylik hisob-kitob" tab qo'shildi (Moliyaviy hisobot, Oylik hisob-kitob, Qarzdorlar)
- **O'quvchi profili**: "Oylik hisob-kitob" tab — jami 12 ustun (davr, oylik to'lov, oldingi qarz/ortiqcha, kerak, to'langan, qarz, ortiqcha, kelgan, smena, soat, holat)

### New Feature Notes (Added)
- **Groups**: `/api/groups` CRUD — id, name, teacherId, courseId, shift. Frontend: guruhlar.tsx with full CRUD dialog
- **Exams**: `/api/exams` CRUD — id, studentId, title, date, maxScore, score, notes. Frontend: imtihonlar.tsx with stats (avg, max, min)
- **Student Profile**: `/oquvchilar/:id` — shows student info, payment history, attendance history, exam results
- **NotificationBell**: polls `/api/reports/notifications` every 5 min — shows debtor count + low attendance students
- **Excel Export**: `/api/reports/export/students`, `/api/reports/export/financial`, `/api/reports/export/debtors` — uses xlsx package; buttons in oquvchilar.tsx and hisobotlar.tsx
- **Telegram settings**: Sozlanmalar → "Telegram" tab — bot token + chat ID fields, message templates (UI only, integration placeholder)
- **Timetable**: `/jadval` — reads students grouped by teacher+shift, shows weekly schedule visualization
- **Foydalanuvchilar page**: `/foydalanuvchilar` — standalone admin-only user management page (separate from Sozlanmalar)
- **Attendance student history**: `GET /api/attendance/student/:id?limit=N` — per-student attendance records

### Feature Notes
- **Branding management**: Sozlanmalar → "Brend" tab — logo & login banner upload (POST /api/upload with multer, saved to `artifacts/api-server/uploads/`, served via `/api/uploads/` static), app name (shown in sidebar, login, browser title), org name (shown in documents). AppLayout and login.tsx use settings.appName/logoUrl/bannerUrl dynamically
- **File upload**: POST `/api/upload` accepts multipart/form-data (image/* only, max 5MB), returns `{ url: string }`. Static files at `/api/uploads/*`
- **Sidebar colors**: Sozlanmalar → "Sidebar sozlamalari" tab — 8 color pickers, live preview, save to DB, applied in AppLayout.tsx via inline styles
- **User management**: Sozlanmalar → "Foydalanuvchilar" tab (admin only) — full CRUD, search, role filter, status toggle
- **Teacher login**: O'qituvchilar add dialog has "Login va parol yaratish" checkbox — creates linked user account with role=teacher
- **Teacher edit**: shows linked user login management (change username/password/status)
- **Diplom/Sertifikat logic** (age-based):
  - age > 14, 3+ months, 60+ days → DIPLOM; reason: "14 yoshdan yuqori, 60+ kun davomad — Diplom"
  - age ≤ 14, 3+ months, 60+ days → SERTIFIKAT; reason: "14 yosh yoki kichik — Sertifikat"
  - 2+ months, 40+ days → SERTIFIKAT (no upper bound); reason: "2 oy va 40+ kun davomad — Sertifikat"
  - else → no cert; reason: "Davomad yetarli emas"
- **Sertifikatlar filters**: Barchasi, Diplom oladiganlar, Sertifikat oladiganlar, Davomadi yetarli emas, Yoshi 14 dan yuqori, Yoshi 14 yoki kichik, Bitirganlar
- **Attendance fix**: GET /api/attendance returns ALL active students for given teacherId+shift with default "absent" status. Only students where startDate <= selected date are shown.
- **Weekend exclusion**: `missing-days` endpoint skips Saturday and Sunday when generating missing day list. Attendance can still be saved on any day.
- **Student weekly schedule**: `weeklyDays` field on students (3 or 5, default 5). Shown in student form as "Haftada dars kunlari".
- **Monthly debt calculation**: `GET /api/attendance/monthly-debt?teacherId=&shift=&month=` returns per-student attendance-based debt.
  - `classDaysInMonth` = weekdays (Mon-Fri) count in the month
  - `effectiveClassDays` = classDaysInMonth for 5-day students, ×3/5 for 3-day students
  - `dailyRate` = monthlyFee / effectiveClassDays
  - `totalOwed` = attendedDays × dailyRate
  - `balance` = totalPaid − totalOwed (negative = debt)
- **Davomad page**: Now has 2 tabs — "Davomat" (daily attendance) and "Oylik Qarzdorlik" (monthly debt report). Student start dates shown in table. Date input min set to group's earliest start date.

### Workflow Fix
If API server fails with `EADDRINUSE: address already in use :::8080`, run:
```bash
fuser -k 8080/tcp && fuser -k 22444/tcp
```
Then restart both workflows.
