-- New schedule activity is transactional. Existing approvals and payroll records
-- already have timestamps, so the view reads those directly without backfilling.
CREATE TABLE store_changes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    kind text NOT NULL CHECK (kind IN ('INSERT','UPDATE','DELETE','RESET')),
    previous jsonb,
    current_value jsonb NOT NULL
);

CREATE FUNCTION shift_snapshot(person bigint, day date, starts time, ends time,
                               rest integer, rate integer) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('staffId',person,'name',e.name,'date',day,
        'start',to_char(starts,'HH24:MI'),'end',to_char(ends,'HH24:MI'),'rest',rest,'wage',rate,
        'amount',((extract(epoch FROM ends-starts)::bigint/60 +
            CASE WHEN ends<=starts THEN 1440 ELSE 0 END - rest)*rate+30)/60)
    FROM employees e WHERE e.id=person
$$;

CREATE FUNCTION track_shift_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    before_value jsonb;
    after_value jsonb;
    approved work_change_requests%ROWTYPE;
BEGIN
    IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
    -- Approved shifts may still be repriced when the hourly rate changes.
    IF TG_OP='UPDATE' AND OLD.wage<>NEW.wage THEN
        SELECT * INTO approved FROM work_change_requests WHERE shift_id=OLD.id
          AND status='APPROVED' ORDER BY id DESC LIMIT 1;
    END IF;
    IF TG_OP<>'INSERT' THEN
        before_value := shift_snapshot(OLD.staff_id,OLD.work_date,
          coalesce(approved.requested_start::time,OLD.start_time),
          coalesce(approved.requested_end::time,OLD.end_time),OLD.break_minutes,OLD.wage);
    END IF;
    IF TG_OP<>'DELETE' THEN
        after_value := shift_snapshot(NEW.staff_id,NEW.work_date,
          coalesce(approved.requested_start::time,NEW.start_time),
          coalesce(approved.requested_end::time,NEW.end_time),NEW.break_minutes,NEW.wage);
    END IF;
    INSERT INTO store_changes(kind,previous,current_value)
        VALUES (TG_OP,before_value,coalesce(after_value,before_value));
    RETURN NULL;
END $$;
CREATE TRIGGER track_shift AFTER INSERT OR UPDATE OR DELETE ON shifts
    FOR EACH ROW EXECUTE FUNCTION track_shift_changes();

CREATE VIEW store_activity AS
SELECT kind,id,changed_at,previous,current_value FROM store_changes
UNION ALL
SELECT r.kind,r.id,r.decided_at,
       shift_snapshot(s.staff_id,s.work_date,r.base_start::time,r.base_end::time,r.break_minutes,r.wage),
       shift_snapshot(s.staff_id,s.work_date,r.requested_start::time,r.requested_end::time,r.break_minutes,r.wage)
FROM work_change_requests r JOIN shifts s ON s.id=r.shift_id WHERE r.status='APPROVED'
UNION ALL
SELECT 'WAGE',h.id,h.recorded_at,jsonb_build_object('wage',h.prior_wage),
       jsonb_build_object('date',h.effective_on,'staffId',e.id,'name',e.name,'wage',h.wage)
FROM staff_history h JOIN employees e ON e.id=h.staff_id WHERE h.kind='WAGE'
UNION ALL
SELECT 'HOLIDAY',h.id,h.reviewed_at,NULL,
       jsonb_build_object('date',h.period,'staffId',e.id,'name',e.name,'amount',
         (SELECT coalesce(sum((w->>'amount')::bigint),0) FROM jsonb_array_elements(h.weeks) w))
FROM weekly_holiday_reviews h JOIN employees e ON e.id=h.staff_id
UNION ALL
SELECT action.kind,c.id,action.event_at,NULL,
       jsonb_build_object('date',c.period,'staffId',item->'person'->'id',
         'name',item->'person'->'name','amount',item->'pay','reason',action.reason)
FROM payroll_closings c CROSS JOIN LATERAL jsonb_array_elements(c.statements) item
CROSS JOIN LATERAL (VALUES ('CLOSE',c.closed_at,NULL::text),('REOPEN',c.reopened_at,c.reopen_reason))
  AS action(kind,event_at,reason)
WHERE action.event_at IS NOT NULL
UNION ALL
SELECT CASE WHEN p.paid THEN 'PAID' ELSE 'UNPAID' END,p.id,p.recorded_at,NULL,
       jsonb_build_object('date',c.period,'staffId',p.staff_id,'name',item->'person'->'name',
         'amount',item->'pay','reason',p.reason)
FROM payroll_payment_events p JOIN payroll_closings c ON c.id=p.closing_id
CROSS JOIN LATERAL jsonb_array_elements(c.statements) item
WHERE (item->'person'->>'id')::bigint=p.staff_id;
