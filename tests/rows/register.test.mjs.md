file: `register.test.mjs`
promise: Every table of the schema snapshot and every loop the worker starts is on the register, `supabase/register.json`, exactly once, each with its group (people, install, exception, off) or its kind and a reason; an exception says what lets it go, a loop that copies from the Engine its reason; a table carries no group beyond the four and none named `open` (#1100)
promise; a table is off there exactly when one of the switch-off checks lists it, and each switched-off column is beside its table exactly when one lists it, naming that check (#1033, #1090).
promise: Every loop that copies from the Engine is named once in ADR 0036's exceptions section, which may record other running loops too; a copy loop it leaves out, a recorded loop the worker does not run, and one written only in a later section all fail (#1100).
promise: Proved red on a snapshot table the register lacks, a register table the snapshot lacks, an entry with no reason, a worker loop the register lacks, "off" disagreeing with the checks, a switched-off column the register lacks, changes alone or does not have (#1090)
promise, and a copies loop ADR 0036 leaves out, records only in a later section, records without a run, or records twice (#1100).
promise: Each foreign key from `hermes_agents` to a switched-off table is on the register beside its table with its action (cascade or set null)
promise, and only there; proved red on such a key added, removed or changing its action without the register (#1107).
promise: An Add-on's tables are not on the register: each table its migrations or its runner make has its reason as `comment on table` in its migrations, proved red on a table with none, an empty one or one a later `is null` takes away, a reason for a table they do not make, and the register listing Add-on tables again (#1821).
promise: `docs/register.md` is the register's page with its counts, its switched-off columns, the keys removing an Agent reaches, and no open group.
runtime: 0.1 s
also guarded by: the switch-off checks
decision: new
decision, extended (#1090, #1100, #1107, #1821)
