CREATE TABLE accounts (
    username varchar(64) PRIMARY KEY,
    password_hash varchar(100) NOT NULL,
    role varchar(10) NOT NULL,
    employee_id bigint UNIQUE REFERENCES employees(id),
    local_only boolean NOT NULL DEFAULT false,
    CHECK ((role = 'OWNER' AND employee_id IS NULL)
        OR (role = 'EMPLOYEE' AND employee_id IS NOT NULL))
);
