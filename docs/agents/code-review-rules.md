# Code Review Rules

## The issue is the contract
- The PR matches its spec and tickets: flag an acceptance item with no code or test in the diff, and code that goes beyond the spec.
- The ticket's acceptance list, the Hermes charter included, is ticked in the PR's body with where each line was proved (#1332): flag a line left unticked, or ticked with no test, file and line, or screenshot named, and any change to Hermes's own code or its Engine image (ADR 0044).

## Existing tests keep their meaning
- Flag an existing test that is deleted, skipped or loosened so it no longer proves what it proved, and a refreshed screenshot baseline with no matching screen change in the diff.
  Safe path: new tests, or a baseline refresh for screens the issue changes.

## Company isolation and roles
- Company data is reached only through the caller's own company (ADR 0004), and Administrator-only actions are checked on the server. Flag a `service_role` query with no owner or company filter, and a permission check that exists only in the browser.

## Keys and secrets
- An Engine's key comes only from its Company's Engine record (or, for unit tests with no database, the server's environment), never from `.env.install`, and a Company's model provider keys are kept in the Engine; none is returned to the browser or logged (ADR 0017, ADR 0018). Flag request bodies, headers or exception text written to logs on a route that receives a key, and any Engine key or address put back in the app's or the worker's environment.

## Database changes
- `install.sh update` applies migrations by itself, before the new app version starts. Flag a migration that drops or rewrites existing data when the issue does not say so, and one the previous app version cannot run against. A change the previous version cannot run against is two migrations (ADR 0023): a first step that only adds, and a `*_cutover.sql` that removes, which `install.sh` applies only once the new app answers; flag a cutover without its first step, a first step that takes something away, and a cutover that drops a table without `-- drops tables` as its first line (the update backs up and checks the install before it, #1295).

## Figures
- On every diff that adds or changes a number shown to a person (Settings, Numbers, Home, the Activity log), a figure's label names exactly what its source counts, and a figure whose source read failed, timed out, answered in part, or marks a row's value unknown shows «Unavailable» with its reason (#3458). Flag a sum, count or cost that turns a missing or unknown value into `0` (`?? 0`, `|| 0`, `COALESCE(..., 0)`, a skipped row), and a label whose word (Conversations, Agents, cost) differs from what the source field counts. Done when every changed figure in the diff is traced to its source field and each unknown path shows «Unavailable».
  Safe path: carry a `null` value to the page and draw it as «Unavailable» / «غير متاح» (`common`'s `unavailable`) with its reason.
