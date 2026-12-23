-- Existing employees have no known hire date. Never rewrite legacy shift snapshots on upgrade.
ALTER TABLE employees ADD COLUMN hired_on date;

CREATE TABLE staff_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    staff_id bigint NOT NULL REFERENCES employees(id),
    effective_on date NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ACTIVE','LEAVE','LEFT','WAGE')),
    wage integer CHECK (wage > 0),
    prior_wage integer CHECK (prior_wage > 0),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind='WAGE' AND wage IS NOT NULL AND prior_wage IS NOT NULL)
        OR (kind<>'WAGE' AND wage IS NULL AND prior_wage IS NULL))
);
CREATE INDEX staff_history_dates ON staff_history(staff_id, effective_on DESC, id DESC);

CREATE FUNCTION store_today() RETURNS date LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'Asia/Seoul')::date
$$;
CREATE FUNCTION staff_status(person bigint, day_at date) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN hired_on > day_at THEN 'BEFORE'
        ELSE coalesce((SELECT kind FROM staff_history WHERE staff_id=person AND kind<>'WAGE'
                       AND effective_on<=day_at ORDER BY effective_on DESC,id DESC LIMIT 1),'ACTIVE') END
    FROM employees WHERE id=person
$$;
CREATE FUNCTION staff_rate(person bigint, day_at date) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT wage FROM staff_history WHERE staff_id=person AND kind='WAGE'
                     AND effective_on<=day_at ORDER BY effective_on DESC,id DESC LIMIT 1),
                    (SELECT wage FROM employees WHERE id=person))
$$;
CREATE VIEW employee_profile AS
    SELECT id,name,grade_id,hired_on,wage AS initial_wage,staff_rate(id,store_today()) AS wage,
           staff_status(id,store_today()) AS employment FROM employees;

-- All schedule writers already lock the employee. Resolve each row on its own work date.
CREATE FUNCTION check_shift_employment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF staff_status(NEW.staff_id,NEW.work_date) IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Not employed on this date' USING ERRCODE='HR409';
    END IF;
    IF TG_OP='INSERT' OR (NEW.staff_id,NEW.work_date) IS DISTINCT FROM (OLD.staff_id,OLD.work_date) THEN
        NEW.wage := staff_rate(NEW.staff_id,NEW.work_date);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER employment_check BEFORE INSERT OR UPDATE OF staff_id,work_date ON shifts
    FOR EACH ROW EXECUTE FUNCTION check_shift_employment();

-- A pending request must be reviewed against its original rate. Approved hours remain locked.
CREATE OR REPLACE FUNCTION guard_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW IS DISTINCT FROM OLD THEN
        IF EXISTS (SELECT 1 FROM work_change_requests WHERE shift_id=OLD.id AND status='PENDING') THEN
            IF NEW.wage IS DISTINCT FROM OLD.wage THEN
                RAISE EXCEPTION 'Review pending request first' USING ERRCODE='HR410';
            END IF;
            RAISE EXCEPTION 'Pending change' USING ERRCODE='WC409';
        END IF;
        IF EXISTS (SELECT 1 FROM work_change_requests WHERE shift_id=OLD.id AND status='APPROVED')
           AND ((to_jsonb(NEW)-'wage') IS DISTINCT FROM (to_jsonb(OLD)-'wage')
                OR NEW.wage IS DISTINCT FROM staff_rate(OLD.staff_id,OLD.work_date)) THEN
            RAISE EXCEPTION 'Approved change' USING ERRCODE='WC409';
        END IF;
    END IF;
    RETURN NEW;
END $$;
