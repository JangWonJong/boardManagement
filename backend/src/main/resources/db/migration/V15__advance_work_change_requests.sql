-- V4 left the submission-time check unnamed. Locate it by definition, not ordinal.
DO $$
DECLARE
    old_check name;
BEGIN
    SELECT conname INTO STRICT old_check FROM pg_constraint
    WHERE conrelid = 'work_change_requests'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%requested_end <= (requested_at AT TIME ZONE %';
    EXECUTE format('ALTER TABLE work_change_requests DROP CONSTRAINT %I', old_check);
END $$;

-- The employee can request a change in advance. Only approval affects payroll.
CREATE FUNCTION guard_change_approval_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'APPROVED' AND NEW.requested_end > (clock_timestamp() AT TIME ZONE 'Asia/Seoul') THEN
        RAISE EXCEPTION 'Requested shift has not ended' USING ERRCODE = 'WC411';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER change_approval_time
BEFORE INSERT OR UPDATE ON work_change_requests
FOR EACH ROW EXECUTE FUNCTION guard_change_approval_time();
