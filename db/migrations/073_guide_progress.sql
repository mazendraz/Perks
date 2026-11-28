-- The Perks mascot guide: which tours and screen hints each staff member has already finished or
-- skipped, so a cashier who signs in on another phone is not walked through the same screen twice.
-- Only the guide id and the outcome are kept; nothing about the shop or its customers.
CREATE TABLE guide_progress (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 guide_id text NOT NULL CHECK (guide_id ~ '^[a-z0-9][a-z0-9:-]{0,63}$'),
 state text NOT NULL CHECK (state IN ('done','skipped')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (user_id, guide_id)
);
REVOKE ALL ON guide_progress FROM PUBLIC;
ALTER TABLE guide_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY guide_progress_own_select ON guide_progress FOR SELECT TO nuqta_runtime
 USING (user_id=app_user());
CREATE POLICY guide_progress_own_insert ON guide_progress FOR INSERT TO nuqta_runtime
 WITH CHECK (user_id=app_user());
CREATE POLICY guide_progress_own_update ON guide_progress FOR UPDATE TO nuqta_runtime
 USING (user_id=app_user()) WITH CHECK (user_id=app_user());
GRANT SELECT, INSERT, UPDATE (state, updated_at) ON guide_progress TO nuqta_runtime;
