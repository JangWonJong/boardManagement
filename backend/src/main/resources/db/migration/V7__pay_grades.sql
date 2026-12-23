CREATE TABLE pay_grades (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(30) NOT NULL CHECK (length(trim(name)) > 0),
    wage integer NOT NULL CHECK (wage > 0)
);
CREATE UNIQUE INDEX pay_grades_name_unique ON pay_grades (lower(trim(name)));

-- Grade rates are defaults. Employee and shift wages remain independent snapshots.
ALTER TABLE employees ADD COLUMN grade_id bigint REFERENCES pay_grades(id);
