-- For databases created before Milestone 3 (fresh installs get this from schema.sql; new tables are created by npm run db:migrate).
ALTER TABLE courses ADD COLUMN owner_id BIGINT UNSIGNED NULL, ADD KEY ix_course_owner (owner_id);
ALTER TABLE topics MODIFY type ENUM('video','material','note','assignment') NOT NULL, ADD COLUMN body TEXT NULL, ADD COLUMN file_name VARCHAR(200) NULL, ADD COLUMN file_path VARCHAR(300) NULL;
ALTER TABLE activity_days ADD COLUMN active_sec INT UNSIGNED NOT NULL DEFAULT 0;
