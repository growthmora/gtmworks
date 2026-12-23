---
status: accepted
date: 2026-12-23
---

# A Routine that runs only when something is new looks with gtmworks's own fixed code

From Omar's decision 0229 (vault), built by #4204. It stands beside [ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)
and [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md), and changes neither.

## Context

- Some systems cannot send an event, so an Agent looks on a schedule, and every look wakes the model. Most find nothing.
- Hermes v0.23.0 has two gates before a cron job's Agent is woken (`cron/scheduler.py`, read in the pinned image):
  - `script`: a file of the profile's `scripts/` folder runs first. A last line of `{"wakeAgent": false}` skips the Agent; other
    text is put before the prompt; a file that fails wakes the Agent with its error.
  - `monitor_url`: a page is fetched, and the Agent is woken when its bytes differ from the last time.
- A `script` runs inside the Engine's container, which holds the Company's model sign-in, every Member's private Conversations
  and other Agents' memory. ADR 0018 and ADR 0020 keep off whatever runs an Agent's own code, or reads a path it chooses, there.
  So gtmworks refuses `script`, `no_agent`, `monitor_script` and `workdir` on a Routine.
- An App's connection lives in the gateway's process, and a script gets no key of the Engine's
  ([app-read](../engine-probes/app-read.md), [routine-look](../engine-probes/routine-look.md)).

## Decision

1. **Hermes's `script` gate carries the check, and the script is gtmworks's.** gtmworks's plugin writes one small file a Routine,
   the same for all but its name. It runs the plugin's own `look_script.py`, which asks the plugin in the gateway, which reads the
   App with no model.
2. **What ADR 0018 keeps off is code or a path that somebody supplies, and nobody supplies any here.** A person picks data: an App
   from gtmworks's list, a kind of record, and one comparison. It is checked when it is saved, kept in the Agent's own profile,
   and only ever sent to the App as a filter. The refusal of the four fields stays for the screen and the routes.
3. **An Agent's scheduling tool is held to the same.** Hermes's `cronjob_manage` takes a `script`, and until now only the empty
   folder kept an Agent from one. The folder now holds files, so the plugin's `pre_tool_call` hook refuses `script`, `no_agent`,
   `workdir` and a script as `monitor`, and a call that would take the person's choice off. This is not a new limit on an Agent
   (ADR 0020): it is the exception ADR 0020 already names, held where it had no guard.
4. **`monitor_url` does not carry it.** It wakes the Agent on its first look, so old records would all count as new; it moves its
   mark before the Run starts, so a Run that could not start would be lost; and a page that fails never wakes the Agent.
5. **The check may read and nothing else.** It calls three read tools of the App by name (`app_read.py` READS), through the
   Agent's own sign-in.
6. **It never guesses "nothing new".** Whatever goes wrong fails the script, so the Agent is woken and told. What was seen moves on
   only when the Run's model has answered. A Run that answered once and then failed, or that a restart cut off, may have left
   the work undone, so the next look tells what that Run was told once more and says that it did not finish. Each record is
   told twice at most, so one that breaks every Run told of it does not start one at every look for good; the Routine's row
   says that its last run did not finish.
7. **Hermes keeps the Routine, the plugin keeps what was seen** ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)).
   gtmworks's database keeps only that a person changed the choice.

## Consequences

- Hermes makes an empty session for every fire, before it runs the script. The plugin removes the empty ones of looks that woke
  nobody, with Hermes's own delete of an empty session, and a Routine's run history leaves those looks out.
- An App that stays down wakes the Agent on every look until it is back, and each of those costs a Run.
- What an App's records say reaches the Agent's prompt, as it does when the Agent reads the App itself. Hermes stops a Run whose
  prompt reads as orders to the Agent, and a record so named would stop the Routine at every look, so the plugin asks the same
  scan first and tells that record by its id alone.
- A Routine watches a web page or runs only when something is new in an App, never both: Hermes looks at the page first, and one
  that did not change stops the Routine before the look, a failed look and "Run now" included.
- The next App is one more module beside `odoo_records.py` and one more line in the list. A page or a Messenger history is not a
  reason to let a script in.

## Considered options

- **Let a person write the check.** Rejected: it is code in the Engine's container.
- **Look from gtmworks's worker and start the Routine from there.** Rejected: a second scheduler beside Hermes's, with a copy of
  every schedule.
- **Give the script the Engine's key.** Rejected: the key opens every route of the listener. The script holds a key that asks for
  a look of its own profile and nothing else.
