CREATE TABLE employees (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(30) NOT NULL CHECK (length(trim(name)) > 0),
    wage integer NOT NULL CHECK (wage > 0)
);

CREATE TABLE shifts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id bigint NOT NULL REFERENCES employees(id),
    work_date date NOT NULL,
    start_time time NOT NULL,
    end_time time NOT NULL,
    break_minutes integer NOT NULL CHECK (break_minutes BETWEEN 0 AND 1439),
    wage integer NOT NULL CHECK (wage > 0)
);

CREATE INDEX shifts_date_idx ON shifts(work_date);
CREATE INDEX shifts_staff_idx ON shifts(staff_id);
