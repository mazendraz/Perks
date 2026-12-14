# Working rules for this repo

- Work directly on `master` (the main branch) and push to `origin master`. Do not create worktrees or feature branches.

## Production rules (from the 14 Dec 2026 outage)

- Postgres runs as the regular user `perks`. Never re-enable `RemoveIPC` on the host, and never remove
  `/etc/systemd/logind.conf.d/10-perks-keep-ipc.conf`. With `RemoveIPC=yes`, every SSH/deploy session as
  `perks` deletes Postgres's shared memory and every query fails
  (`could not open shared memory segment "/PostgreSQL.…"`).
- The system `postgresql` service (port 5432) is NOT the app database. The app DB is the native cluster on
  127.0.0.1:55432 (`/opt/perks/.local/native-postgres`), started by `perks.service` (`npm run db:up`).
  To restart the DB, restart `perks`, not `postgresql`.
- `/health/ready` must run a real query. A deploy is not finished until `/health/ready` is ready AND a
  sign-in on `/login` works.
- The auth hook must never require a previous session's CSRF token on the sign-in route. Any change to
  CSRF, session cookies or portals needs a test for "already signed in to another portal, then sign in
  on /login".
- No hand edits on the server. Fixes go through a commit on `master` and `scripts/deploy.sh <sha>`.
