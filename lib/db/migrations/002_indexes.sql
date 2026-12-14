-- Online B-tree, partial, and unique indexes for all hot query paths and foreign keys.
-- Built CONCURRENTLY (must run outside an explicit BEGIN/COMMIT transaction).
SET lock_timeout = '5s';
SET statement_timeout = '60s';

-- Attendance (largest & fastest-growing table)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_student_date_shift
  ON attendance (student_id, date, shift);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_date_shift
  ON attendance (date, shift);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_present_student_date
  ON attendance (student_id, date)
  WHERE status = 'present';

-- Payments (active revenue & student balances)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_payments_active_student_date
  ON payments (student_id, date)
  WHERE status = 'active';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_payments_active_date
  ON payments (date)
  WHERE status = 'active';

-- Student periods (prevent concurrent duplicate periods + speed up monthly billing)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_student_periods_student_start
  ON student_periods (student_id, start_date);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_student_periods_start_date
  ON student_periods (start_date);

-- Students (group lookups, teacher scoping, course FK)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_students_active_teacher_shift
  ON students (teacher_id, shift)
  WHERE status = 'active';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_students_course_id
  ON students (course_id);

-- Permissions (checked on every non-admin request)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_permissions_role_module
  ON permissions (role, module);

-- History, exams, certificates, expenses
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_student_history_student_changed
  ON student_history (student_id, changed_at DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_exams_student_id
  ON exams (student_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_certificates_student_id
  ON certificates (student_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_active_date
  ON expenses (date)
  WHERE status = 'active';

-- DOWN (reversible rollback):
-- DROP INDEX CONCURRENTLY IF EXISTS idx_attendance_student_date_shift, idx_attendance_date_shift, idx_attendance_present_student_date, idx_payments_active_student_date, idx_payments_active_date, idx_student_periods_student_start, idx_student_periods_start_date, idx_students_active_teacher_shift, idx_students_course_id, idx_permissions_role_module, idx_student_history_student_changed, idx_exams_student_id, idx_certificates_student_id, idx_expenses_active_date;
