---
status: accepted
date: 2026-12-05
---

# A new migration's version is made from its own ticket

Omar's yes to #1629 (2026-12-05, his answer to question 63). The rule is written once, in the header of
`scripts/migration-version.mjs`, which makes the version; `AGENTS.md` sends a session there before it adds a migration.

## Context

- A session gave its migration "the next version after `main`'s". Sessions building at the same time read the same
  `main` and took the same version; the first to merge won, and the second failed *every migration has a version of
  its own* (`tests/migration-statements.test.mjs`) in its merge-queue group, though its own run was green. On
  2026-12-05, 06:00Z to 12:30Z, 14 of 36 groups failed that way; #1434 was removed four times in six hours, each after
  renumbering. #737, #816, #819, #1071, #1214 and #1247 were the same collision, each fixed for its one pair.
- Every runner applies migrations in the order their names sort in, which is the order of their versions while every
  version has 14 digits (#694). The installer (`scripts/install.sh`, `apply_migrations`) records each file by name in
  `gtmworks_install.schema_migrations` and applies every file it has not recorded, whatever its version.

## Decision

1. **A new migration's version is made from its own ticket**: a day, the ticket's number and the migration's place
   on that day, as the header of `scripts/migration-version.mjs` words it, and `node scripts/migration-version.mjs
   <ticket> <name>` prints the file's path. The ticket is also the first `#<n>` on the migration's first line, as every
   migration already names it; a cutover that drops tables keeps `-- drops tables` first and names it on the next.
2. **One ticket has one pull request**, so two pull requests built from one `main` differ in the ticket's digits and
   never meet on one version; nothing is coordinated and no other pull request is read. A version made once is kept.
   A second pull request for a ticket whose first is still open is the one way two meet: it waits for the first.
3. **A version older than one already on `main` still merges.** An install that applied the newer migration applies
   the older one on its next update: the installer applies by name, not by the newest version it applied
   (`tests/older-migration-update.mjs` replays it). The same loop, by name, is copied in
   `scripts/install-before-company-engine.sh` (the release before the Engine records, which the install proof
   installs), and `scripts/get.sh` (`missing_from`) compares migrations by name too. Every other place that replays
   migrations starts from an empty database each time and applies every file in order: the local stack and each
   browser lane (`scripts/local-db.sh`, `supabase start` on a fresh project or `supabase db reset`), `tests/db.sh` and
   the schema snapshot (#780), which read that stack, and the install proof, whose areas each make a fresh install and update it with the installer.
4. **A migration that must run after another open pull request's** (it changes the same function, view, policy or
   column, or reads what the other makes) is the one kind the rule cannot make safe: its version may sort before the
   other's. It is seen when the two meet, as a conflict in `supabase/schema.sql` or the snapshot's check red on the
   combined tree. That pull request waits for the other to merge, merges `main`, takes its version again from the
   command, and writes its migration over what the other left. A migration that changes rows (an update, a delete,
   a backfill) can differ by order in its rows alone, which the snapshot cannot see: it keeps its version only while
   it sorts after every migration on `main`, and takes it again when merging `main` brings one that sorts after it.
5. **The versions from before the rule keep theirs**, `20270613135400_agent_visibility_log.sql` among them: every
   version up to `20270615000000` (`ruleStart`) is from before it, and its last six digits are not a ticket.
   `tests/migration-version.test.mjs` fails a migration added after that point whose version breaks the rule, and
   one added at or before it.

## Considered options

- **The time the migration was written, to the second.** Refused: two sessions can still write in the same second,
  so it is unlikely rather than impossible; and `main`'s versions already run months ahead of the clock, so a
  migration stamped today would sort before the ones it was written against.
- **The next version after `main`'s, renumbered on each collision.** The cause of the failures above.

## Consequences

- An install updated between two merges applies two migrations of one day in the order they merged, while a fresh
  install applies them in the order of their tickets. They are independent by item 4, so both orders give one schema.
- The day moves forward by one with each merged migration-day, as the versions already did.
- A ticket above 99999 needs a new rule.
