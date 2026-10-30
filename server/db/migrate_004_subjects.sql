-- Milestone 3 follow-up: subjects are assigned to faculty by HOD/Principal/Admin.
ALTER TABLE courses ADD COLUMN department_id SMALLINT UNSIGNED NULL;
