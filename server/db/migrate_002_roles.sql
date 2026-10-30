-- For databases created before Milestone 2 (fresh installs get all of this from schema.sql).
ALTER TABLE students MODIFY role VARCHAR(16) NOT NULL DEFAULT 'student', ADD COLUMN active TINYINT(1) NOT NULL DEFAULT 1, ADD COLUMN year TINYINT UNSIGNED NULL;
-- then run: npm run db:migrate (creates the new tables) and insert user_roles rows for existing users:
-- INSERT IGNORE INTO user_roles (user_id, role) SELECT id, role FROM students;
