CREATE TABLE weekly_holiday_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period date NOT NULL CHECK (extract(day FROM period)=1),
  staff_id bigint NOT NULL REFERENCES employees(id),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_by text NOT NULL,
  basis jsonb NOT NULL,
  weeks jsonb NOT NULL CHECK (jsonb_typeof(weeks)='array')
);
CREATE INDEX holiday_latest ON weekly_holiday_reviews(period,staff_id,id DESC);
