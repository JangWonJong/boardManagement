CREATE TABLE payroll_closings (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    period date NOT NULL CHECK (extract(day FROM period)=1),
    closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    closed_by text NOT NULL,
    statements jsonb NOT NULL CHECK (jsonb_typeof(statements)='array'),
    reopened_at timestamptz,
    reopened_by text,
    reopen_reason varchar(300),
    CHECK ((reopened_at IS NULL AND reopened_by IS NULL AND reopen_reason IS NULL) OR
           (reopened_at IS NOT NULL AND reopened_by IS NOT NULL AND reopen_reason IS NOT NULL
            AND length(btrim(reopen_reason))>0))
);
CREATE UNIQUE INDEX payroll_one_active ON payroll_closings(period) WHERE reopened_at IS NULL;
CREATE INDEX payroll_revisions ON payroll_closings(period,id DESC);

-- Writers take a shared lock. Closing/reopening takes the same key exclusively before
-- querying the month, so a concurrent write either commits first or sees the new lock.
CREATE FUNCTION guard_closed_payroll() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    first_day date;
    second_day date;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(42170,10);
    IF TG_TABLE_NAME='shifts' THEN
        IF TG_OP <> 'INSERT' THEN first_day := OLD.work_date; END IF;
        IF TG_OP <> 'DELETE' THEN second_day := NEW.work_date; END IF;
    ELSE
        IF TG_OP <> 'INSERT' THEN SELECT work_date INTO first_day FROM shifts WHERE id=OLD.shift_id; END IF;
        IF TG_OP <> 'DELETE' THEN SELECT work_date INTO second_day FROM shifts WHERE id=NEW.shift_id; END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM payroll_closings WHERE reopened_at IS NULL AND period IN
        (date_trunc('month',first_day)::date,date_trunc('month',second_day)::date)) THEN
        RAISE EXCEPTION 'Payroll closed' USING ERRCODE='PY409';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER check_closed_payroll BEFORE INSERT OR UPDATE OR DELETE ON shifts
    FOR EACH ROW EXECUTE FUNCTION guard_closed_payroll();
CREATE TRIGGER check_closed_payroll BEFORE INSERT OR UPDATE OR DELETE ON work_change_requests
    FOR EACH ROW EXECUTE FUNCTION guard_closed_payroll();
