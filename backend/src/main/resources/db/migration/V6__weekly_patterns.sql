CREATE TABLE weekly_patterns (
    staff_id bigint NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    start_time time NOT NULL,
    end_time time NOT NULL,
    break_minutes integer NOT NULL CHECK (break_minutes BETWEEN 0 AND 1439),
    PRIMARY KEY (staff_id, weekday)
);
