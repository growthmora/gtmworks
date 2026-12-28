---
status: accepted
date: 2026-12-27
---

# A Routine that starts after others waits with Hermes's own gate and run-now

Built by #5424. It uses the gate of [ADR 0079](0079-a-routine-that-runs-only-when-something-is-new-looks-with-gtmworkss-own-fixed-code.md)
and lives where [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md) puts work about Agents: in gtmworks's plugin.

## Context

- A Routine that decides from other Agents' work was tied to them by clock times alone: set too early it read an old result, or
  none, and nobody was told.
- Hermes v1.1.0 schedules each cron job by itself. `context_from` hands a job the last result of another job of the same profile,
  whatever day that is from, and starts nothing. Nothing in Hermes ties jobs of two profiles, and each Agent is a profile.
- Hermes has the two parts that are needed ([routine-after](../engine-probes/routine-after.md)): a run-now that any part of the
  gateway may ask for (`trigger_job`), and the `script` gate, whose output is put before the prompt and which may leave the Agent
  asleep.
- What one Agent's Routine answers may be something that a Member who talks to the waiting Agent may not see.

## Decision

1. **One setting on the waiting Routine, and no workflow.** It names the Routines to start after. gtmworks's plugin keeps it, and
   what became of each day, in the waiting Agent's own profile. gtmworks's database keeps only who changed it, and its Activity
   log line names no source, as its readers may not see every Agent.
2. **Hermes schedules and runs everything.** The plugin looks at the sources' own run ledgers in the gateway every 45 seconds, and
   asks Hermes for a run of the waiting Routine once the last awaited one finished. The Routine's own time stays in Hermes and is
   the latest time. No time is computed but by Hermes's own `compute_next_run`.
3. **The gate settles what each fire is.** It is one claim in one database, so an Engine that restarts, a source that finishes
   twice and a latest time in the same minute add no second run. A day holds one full run, or one that named what was missing and
   then one full run. A full run that failed is started once more and told to check what it did, and never a third time. A run a
   person asks for always runs, is told how things stand, and is not the day's. A start belongs to the choice it was decided by:
   once that is taken off nothing is started for it, and once it is changed its start is not the new choice's full run.
4. **A day is a calendar date in the waiting Routine's time zone.** A source's run counts for the date it started on, and moments
   are compared as instants. After midnight a late source starts nothing.
5. **It never waits for what will not come, and never hides it.** A source that is paused, over, gone, or not scheduled on the day
   is not waited for and is named as such; an earlier day's result carries its date. A source is never run again by this.
6. **Only the final reply of the source's own run is passed**, found by the run's id: never a private Conversation, a Team chat, a
   Task or the run's Steps. It is told as another Agent's report, every line marked as quoted: data, which asks for nothing and
   gives no right to publish, spend or manage the team. One Hermes's own scan would stop a Run for is withheld by name, so a bad
   reply never stops the waiting Routine. A Routine a webhook starts cannot be a source: its reply can carry an outsider's words.
7. **Only an Administrator links two Agents' Routines**, in their own message to the main Agent or in the Routine's settings
   (#5426), by the one set of rules in the plugin (`after_choice.py`). In a message, its answer names each Member who may
   talk to the waiting Agent and not to a source's, and nothing is set until the Administrator says yes in their next message:
   as for removing an Agent (`removals.py`), the plugin holds it to a later turn of the same Administrator, and the main Agent
   reads what they answered. In the settings gtmworks checks the Role, names the same Members, and
   sends the choice only once they were agreed to by name. On the screen a source of an Agent the reader does not see is "another Agent's Routine", with nothing more.
8. **A paused Routine is never started.** Hermes's run-now switches one on, so the plugin looks at the pause under the lock of
   Hermes's own store.
9. **Refused**: a loop, however long; a waiting Routine that runs more than once a day, at an interval or one time; one with a
   script, a watched page or a look of its own, as Hermes has one gate for each job; more than eight sources.

## Consequences

- A waiting Routine starts within two minutes after its last source: the plugin's look, then Hermes's own tick.
- At its latest time on a day that had its full run, Hermes still writes a fire that woke nobody in its ledger. The Routine's runs,
  its last run and Numbers leave those out.
- Hermes does not try a job with a script again when its model could not be reached, so the plugin's one retry covers that too,
  five minutes later, as Hermes's own.
- It leans on private names of the Engine. The probe runs at every bump of the pin (`docs/agents/checks.md`).

## Considered options

- **A canvas or a workflow of steps.** Rejected: a second scheduler, with its own runs and results beside Hermes's.
- **Starting it from gtmworks's worker.** Rejected: the worker would need a copy of every schedule and run.
- **`context_from` across profiles.** Rejected: it hands over whatever ran last without its date or its failure, and starts nothing.
- **Hermes's Tasks with dependencies.** Rejected: a Routine makes no Task, and its result would leave the Routine.
