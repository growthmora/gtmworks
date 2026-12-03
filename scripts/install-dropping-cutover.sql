-- drops tables
-- The install job's cutover that drops a table (#1295, the staged-update area of scripts/ci-install-check.sh): a release
-- carrying it backs the install up and checks the archive before its first migration, and drops the table the job made.
drop table public.backup_before_drop;
