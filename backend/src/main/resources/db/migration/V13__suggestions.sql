CREATE TABLE suggestions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author varchar(64) REFERENCES accounts(username) ON DELETE SET NULL,
    author_role varchar(10) NOT NULL CHECK (author_role IN ('OWNER', 'EMPLOYEE')),
    category varchar(16) NOT NULL CHECK (category IN ('IMPROVEMENT', 'BUG', 'IDEA')),
    title varchar(80) NOT NULL CHECK (length(btrim(title)) > 0),
    body varchar(1500) NOT NULL CHECK (length(btrim(body)) > 0),
    status varchar(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'REVIEWING', 'DONE')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX suggestions_by_author ON suggestions (author, id DESC);

-- Only counts are needed by the scheduled check. Each window ends at 09:00 KST, exclusive.
CREATE VIEW suggestion_daily_counts AS
SELECT (created_at AT TIME ZONE 'Asia/Seoul' - interval '9 hours')::date + 1 AS report_day,
       count(*) AS post_count
FROM suggestions
GROUP BY 1;
