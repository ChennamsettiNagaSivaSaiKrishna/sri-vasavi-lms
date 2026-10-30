-- Attendance is now automatic (login presence). For databases created earlier:
ALTER TABLE activity_days ADD COLUMN online_sec INT UNSIGNED NOT NULL DEFAULT 0, ADD COLUMN last_ping DATETIME NULL, ADD COLUMN present TINYINT(1) NOT NULL DEFAULT 0;
DROP TABLE IF EXISTS attendance_records;
-- then run: npm run db:migrate   (creates college_days)
