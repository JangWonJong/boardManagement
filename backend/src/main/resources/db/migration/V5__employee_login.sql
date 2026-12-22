-- Stable username remains the FK for requests, even after a display name edit.
ALTER TABLE accounts
    ADD COLUMN login_name varchar(30),
    ADD COLUMN initial_password boolean NOT NULL DEFAULT false,
    ADD COLUMN password_version integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT staff_login_only CHECK (login_name IS NULL OR role='EMPLOYEE'),
    ADD CONSTRAINT staff_initial_only CHECK (NOT initial_password OR login_name IS NOT NULL);
CREATE UNIQUE INDEX accounts_login_id ON accounts ((COALESCE(login_name,username)));
