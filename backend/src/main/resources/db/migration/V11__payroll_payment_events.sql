-- Manual acknowledgements only. The immutable closing holds the amount.
CREATE TABLE payroll_payment_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    closing_id bigint NOT NULL REFERENCES payroll_closings(id),
    staff_id bigint NOT NULL,
    paid boolean NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    recorded_by text NOT NULL,
    reason varchar(300),
    CHECK ((paid AND reason IS NULL) OR
           (NOT paid AND reason IS NOT NULL AND length(btrim(reason))>0))
);
CREATE INDEX payment_history ON payroll_payment_events(closing_id,staff_id,id DESC);
