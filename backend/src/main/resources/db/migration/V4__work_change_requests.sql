-- All shift timestamps are store-local (Asia/Seoul). Audit timestamps are instants.
CREATE TABLE work_change_requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    shift_id bigint NOT NULL REFERENCES shifts(id),
    requested_by varchar(64) NOT NULL REFERENCES accounts(username),
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    base_approval_id bigint,
    base_start timestamp NOT NULL,
    base_end timestamp NOT NULL,
    break_minutes integer NOT NULL CHECK (break_minutes >= 0),
    wage integer NOT NULL CHECK (wage > 0),
    requested_start timestamp NOT NULL,
    requested_end timestamp NOT NULL,
    kind text NOT NULL CHECK (kind IN ('EXTEND','SHORTEN')),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 300),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
    decided_by varchar(64) REFERENCES accounts(username),
    decided_at timestamptz,
    decision_note text,
    UNIQUE (shift_id,id),
    FOREIGN KEY (shift_id,base_approval_id) REFERENCES work_change_requests(shift_id,id),
    CHECK (requested_end > requested_start + make_interval(mins => break_minutes)),
    CHECK (requested_end - requested_start < interval '24 hours'),
    CHECK (requested_start = date_trunc('minute',requested_start)
       AND requested_end = date_trunc('minute',requested_end)),
    CHECK (requested_end <= (requested_at AT TIME ZONE 'Asia/Seoul')),
    CHECK ((requested_start,requested_end) <> (base_start,base_end)),
    CHECK ((kind='EXTEND' AND requested_start <= base_start AND requested_end >= base_end)
        OR (kind='SHORTEN' AND requested_start >= base_start AND requested_end <= base_end)),
    CHECK ((status='PENDING' AND decided_at IS NULL AND decided_by IS NULL)
        OR (status<>'PENDING' AND decided_at IS NOT NULL AND decided_by IS NOT NULL
            AND decided_at >= requested_at AND
            ((status='CANCELLED') = (decided_by=requested_by)))),
    CHECK (status <> 'REJECTED' OR nullif(btrim(decision_note),'') IS NOT NULL)
);
CREATE UNIQUE INDEX one_open_change ON work_change_requests(shift_id) WHERE status='PENDING';
CREATE INDEX approval_lookup ON work_change_requests(shift_id,id DESC) WHERE status='APPROVED';
CREATE INDEX change_history ON work_change_requests(requested_by,id DESC);
CREATE INDEX change_inbox ON work_change_requests(status,requested_at);

-- One row per shift. Read the most recent approved absolute interval, never sum deltas.
CREATE VIEW effective_work AS
SELECT s.id AS shift_id,s.staff_id,s.work_date,s.wage,s.break_minutes,a.id AS approval_id,
       s.work_date+s.start_time AS planned_start,
       s.work_date+s.end_time + CASE WHEN s.end_time<=s.start_time THEN interval '1 day' ELSE interval '0' END AS planned_end,
       coalesce(a.requested_start,s.work_date+s.start_time) AS actual_start,
       coalesce(a.requested_end,s.work_date+s.end_time +
          CASE WHEN s.end_time<=s.start_time THEN interval '1 day' ELSE interval '0' END) AS actual_end
FROM shifts s LEFT JOIN LATERAL (
    SELECT id,requested_start,requested_end FROM work_change_requests
    WHERE shift_id=s.id AND status='APPROVED' ORDER BY id DESC LIMIT 1
) a ON true;

CREATE VIEW work_settlement AS
SELECT w.*, (minutes::bigint*wage+30)/60 AS base_pay
FROM (SELECT e.*,floor(extract(epoch FROM actual_end-actual_start)/60)::int-break_minutes AS minutes
      FROM effective_work e) w;

-- Preserve reviewed terms. Deletion is also blocked by the request FK.
CREATE FUNCTION guard_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW IS DISTINCT FROM OLD AND EXISTS (
        SELECT 1 FROM work_change_requests WHERE shift_id=OLD.id AND status IN ('PENDING','APPROVED')
    ) THEN RAISE EXCEPTION 'plan has a pending or approved change' USING ERRCODE='WC409'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER guard_plan BEFORE UPDATE ON shifts FOR EACH ROW EXECUTE FUNCTION guard_plan();

-- Service contract: READ COMMITTED; actor comes from authenticated principal only.
-- All schedule writers must take the same employee lock, then shift lock.
CREATE FUNCTION request_change(actor text, target bigint, expected_approval bigint,
    new_start timestamp, new_end timestamp, why text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE w effective_work%ROWTYPE; employee bigint; result bigint;
BEGIN
    SELECT employee_id INTO STRICT employee FROM accounts WHERE username=actor AND role='EMPLOYEE';
    PERFORM 1 FROM employees WHERE id=employee FOR UPDATE;
    PERFORM 1 FROM shifts WHERE id=target AND staff_id=employee FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not own shift' USING ERRCODE='WC403'; END IF;
    SELECT * INTO STRICT w FROM effective_work WHERE shift_id=target;
    IF expected_approval IS DISTINCT FROM w.approval_id THEN RAISE EXCEPTION 'stale base' USING ERRCODE='WC409'; END IF;
    IF new_start::date<>w.work_date THEN RAISE EXCEPTION 'work date changed' USING ERRCODE='WC400'; END IF;
    INSERT INTO work_change_requests(shift_id,requested_by,base_approval_id,base_start,base_end,
        break_minutes,wage,requested_start,requested_end,kind,reason)
    VALUES(target,actor,w.approval_id,w.actual_start,w.actual_end,w.break_minutes,w.wage,new_start,new_end,
        CASE WHEN new_end-new_start>w.actual_end-w.actual_start THEN 'EXTEND' ELSE 'SHORTEN' END,why)
    RETURNING id INTO result;
    RETURN result;
END $$;

CREATE FUNCTION decide_change(actor text, target bigint, action text, note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE r work_change_requests%ROWTYPE; w effective_work%ROWTYPE; employee bigint; sid bigint;
BEGIN
    SELECT s.staff_id,s.id INTO STRICT employee,sid FROM shifts s
        JOIN work_change_requests c ON c.shift_id=s.id WHERE c.id=target;
    PERFORM 1 FROM employees WHERE id=employee FOR UPDATE;
    PERFORM 1 FROM shifts WHERE id=sid FOR UPDATE;
    SELECT * INTO STRICT r FROM work_change_requests WHERE id=target FOR UPDATE;
    IF r.status<>'PENDING' THEN RAISE EXCEPTION 'already decided' USING ERRCODE='WC409'; END IF;
    IF action='CANCELLED' THEN
        IF actor IS DISTINCT FROM r.requested_by THEN RAISE EXCEPTION 'not requester' USING ERRCODE='WC403'; END IF;
    ELSIF action NOT IN ('APPROVED','REJECTED') OR NOT EXISTS (
        SELECT 1 FROM accounts WHERE username=actor AND role='OWNER'
    ) THEN RAISE EXCEPTION 'owner required' USING ERRCODE='WC403'; END IF;
    IF action='APPROVED' THEN
        SELECT * INTO STRICT w FROM effective_work WHERE shift_id=sid;
        IF (w.approval_id,w.actual_start,w.actual_end,w.wage,w.break_minutes)
           IS DISTINCT FROM (r.base_approval_id,r.base_start,r.base_end,r.wage,r.break_minutes)
           OR NOT EXISTS (SELECT 1 FROM accounts WHERE username=r.requested_by AND employee_id=w.staff_id)
        THEN RAISE EXCEPTION 'stale request' USING ERRCODE='WC409'; END IF;
        IF EXISTS (SELECT 1 FROM effective_work e WHERE e.staff_id=employee AND e.shift_id<>sid
            AND e.actual_start<r.requested_end AND e.actual_end>r.requested_start)
        THEN RAISE EXCEPTION 'overlapping shift' USING ERRCODE='WC410'; END IF;
    END IF;
    UPDATE work_change_requests SET status=action,decided_by=actor,decided_at=clock_timestamp(),
        decision_note=note WHERE id=target AND status='PENDING';
END $$;
