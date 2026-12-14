---
status: accepted
date: 2026-12-14
---

# One Update now attempt has one identity, from the request to its result

Omar's call in #3168, from CodeRabbit's review of #3150 (#3098). It does not change [ADR 0058](0058-update-now-through-an-updater-on-the-host.md)'s product decision that the updater on the host runs the update; it decides what one attempt is, and which writes and reads belong to it.

## Context

#3098 made each request an attempt with its own number, so the install owner's browser follows one attempt across pages and reloads and never takes an earlier attempt's result. Four holes were found in it:

1. **An automatic update's result could land on an Owner's request.** The automatic path leaves the row available for a request and writes an unconditional terminal result. A request recorded while the automatic update ran incremented the attempt, and the automatic result then replaced `requested` without changing it, so the window took that result as its own request's.
2. **The request's receipt was two calls.** The route took the state from `request_install_update()` and read the attempt with a second RPC. A request recorded between them could pair one state with the next attempt; a failed second read dropped the attempt filter.
3. **A go-back could lower the attempt.** A restore replaces the database with an older snapshot whose attempt is lower. A window following a newer attempt rejected every valid read as stale until the page reloaded, and could show a request that no longer existed.
4. **A container could slip between the stop path's two listings.** The running and restarting lists were separate `docker ps` calls. An Engine that moved from restarting to running between them was in neither list, so it was stopped by name and not started again.

## Decision

1. **A result names the attempt it ran for.** The updater reads the row's attempt with the button, automatic switch, state and last use. It passes that attempt to every terminal write (`updated`, `current`, `failed`) and the write carries `where attempt=:attempt`, so a result written by a run that read one attempt never lands on a row another request moved to a later one. An automatic update whose result meets a request recorded meanwhile writes nothing; the request stays `requested`, and the next updater run carries it out. A database from before #3098 has no attempt, and its statements stay as they were.
2. **The request answers its own commit.** A new `request_install_update_receipt()` records the request and returns its state, attempt and generation in the same call, and `/api/install-update` answers exactly that. The previous release's `request_install_update()` stays beside it until a `_cutover` migration drops it once this release's app answers ([ADR 0023](0023-a-change-the-previous-release-cannot-run-against-is-staged.md)). The window also numbers each read when sent: a read sent before the request was recorded, and one answered after a later read, never replace what the window follows.
3. **A restore is a new generation.** The install keeps a generation number outside the database a restore replaces (`.gtmworks-generation`). Every restore, a person's or the updater's go-back, publishes the next number onto the restored row: one greater than both the number the host reached and the restored row's own generation, so a window that read the restored row before the publication still accepts it. The number waits in `.gtmworks-generation-pending` until the row takes it, the updater tries it again on every run, and a restore that could not publish it says so instead of reporting plain success. `install_update()` answers the generation with the attempt, and the window compares generations first: a later generation is a newer history whatever attempt its row carries, and a read of an earlier generation is kept out. Within one generation, attempts count as before. So a go-back never makes every later read look stale, and a delayed read from before it never comes back.
4. **The stop path lists each container once, with its state.** One listing per container (the install's services in one query by project label, each Engine and its sandbox by name) asks for both the running and the restarting status in one call and records the state (`{{.ID}} {{.State}}`). The backup sorts the recorded states, so a container that moves from restarting to running cannot be lost, and a listing that fails stops the backup before anything stops.

## Considered options

- **Keeping automatic results apart from a request's** (a second table or a column for the automatic run). Rejected: the row is one install's (ADR 0058), and naming the attempt it belongs to keeps one place and one rule without a second record.
- **Changing `request_install_update()`'s return type in place.** Rejected: the previous release's route calls it while the update's migrations are applied but its app still serves; [ADR 0023](0023-a-change-the-previous-release-cannot-run-against-is-staged.md) keeps that call working until the cutover.
- **A generation stored inside the database.** Rejected: a restore replaces the database, so the number would go back with it; keeping it on the host is what makes it monotonic across restores.
- **Two listings with the state read after each** (a `docker inspect` between them). Rejected: the container can still move between the list and the inspect, and the review's hole is between the two lists.

## Consequences

- A run records nothing when its attempt no longer matches the row: its result is not the Owner's request's, and the request stays for the next run. The updater's log still says what it did.
- A request's receipt carries the generation as well as the attempt, so the window opens on the new request even before its first read.
- A database from before the generation column, and a release from before this one, take no write and behave as before; the generation file is harmless to them.
- A restore that cannot publish its generation says so and keeps the number for the updater's next run, which publishes it under the same update lock a restore takes; the data is not replaced again. The window keeps its last state until that publication, and the number is never lower than the restored history's own, so the publication itself can never be rejected as stale.
- The stop path makes one more listing than before per container, and none can be missed: a backup that cannot list any one of them stops before it stops anything.
- The updater's row read has five values instead of four, and `supabase/tests/install_updates.sql` proves the receipt answers one commit's state, attempt and generation.
