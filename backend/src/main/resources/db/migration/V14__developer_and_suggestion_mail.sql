ALTER TABLE accounts DROP CONSTRAINT accounts_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_role_employee CHECK (
    (role IN ('OWNER', 'DEVELOPER') AND employee_id IS NULL)
    OR (role = 'EMPLOYEE' AND employee_id IS NOT NULL)
);

-- One delivery per new post. Never copy user-supplied text or credentials into this queue.
CREATE TABLE suggestion_mail (
    suggestion_id bigint PRIMARY KEY REFERENCES suggestions(id) ON DELETE CASCADE,
    delivery_key uuid NOT NULL UNIQUE,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    available_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz,
    failed_at timestamptz,
    CHECK (sent_at IS NULL OR failed_at IS NULL)
);
CREATE INDEX suggestion_mail_waiting ON suggestion_mail(available_at)
    WHERE sent_at IS NULL AND failed_at IS NULL;
