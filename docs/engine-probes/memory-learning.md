# What does the Engine give an Agent's Memory and Learning tabs? (#3707, slice 2)

**Every capability the two tabs draw has a route on the management listener, scoped to one profile.** These are how
its memory works (five `memory.*` keys), its long-term memory provider and that provider's fields, the curator's state
with its pause, resume and run, and the learning graph's times. gtmworks keeps nothing of them.

Measured on 2026-12-19 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins. The Engine ran unmodified on a throwaway stack whose network has no route
out, with the install's managed configuration (`scripts/engine-managed.yml`) and gtmworks's plugin. The probe makes
one profile and writes three of its settings. It chooses providers, pauses, resumes and runs the curator, and starts
one Run on the stack's fake model that saves one note. It writes no key.

Run it again with `sh docs/engine-probes/memory-learning/run.sh` (about three minutes). `PROBE_KEEP=1` leaves the stack up.

# 1. The questions

| # | Question |
| --- | --- |
| M1 | Are `memory.user_profile_enabled`, `memory.user_char_limit` and `memory.nudge_interval` settings the Engine describes and keeps, as `memory.memory_enabled` and `memory.memory_char_limit` are? |
| M2 | What does the Engine say about the long-term memory providers, and what does choosing one do? |
| M3 | What do the curator's routes answer, and does a pause take any value? |
| M4 | Does the learning graph give a note the time it was saved? |
| M5 | Does a curator run that names no profile act on one? |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| M1 | **Yes.** The schema describes all five: the two switches as `boolean`, and the two sizes and the nudge as `number`. `memory.provider` is a `select` with the choices `""`, `byterover` and `retaindb`. A fresh profile reads `true`, `true`, `2200`, `1375` and `10`. Each write (`user_profile_enabled` false, `user_char_limit` 2000, `nudge_interval` 0) answered `200 {"ok":true}` and was saved as sent. The Engine reads `nudge_interval` as a whole number and runs no reminder at 0 (`agent/agent_init.py` 1244, `agent/turn_finalizer.py` 864). |
| M2 | `GET /api/memory` answers `{active, providers, builtin_files}`. `active` is `""` for the built-in notes alone, and each provider is `{name, description, available, configured, status, setup}`. `status` is one of `ready`, `needs_config`, `unavailable` and `missing` (`hermes_cli/web_server_memory.py` 321-332). On the pinned image `byterover` is `unavailable`, since it needs the `brv` command installed, which an install never does (ADR 0042). `retaindb` is `needs_config`, since it needs its key. `PUT /api/memory/provider {provider}` refuses a provider that is not ready with `400 "Memory provider 'retaindb' is not ready (needs config)…"`, and an unknown one with `400 "Unknown memory provider 'nosuch'."`. `{"provider":""}` answers `200 {"ok":true,"active":""}`. `GET /api/memory/providers/{name}/config` answers `{name, label, fields, setup}`. Each field is `{key, label, kind, description, placeholder, required, value, is_set, options, url, …}`, a secret's `value` is always `""`, and a select's options are `{value, label}`. `retaindb`: `api_key` (secret, required), `base_url` (text, `https://api.retaindb.com`) and `project` (text). `byterover`: `api_key` (secret) and `auto_extract` (select). `PUT …/config {values}` writes the values, then refuses a provider still not ready with the same 400, and otherwise makes it the profile's provider (`memory_providers.py` 591-614). |
| M3 | `GET /api/curator` answers `{"enabled":true,"paused":false,"interval_hours":168,"last_run_at":null,"min_idle_hours":2.0,"stale_after_days":14,"archive_after_days":30}` on a fresh profile. `PUT /api/curator/paused {"paused":true}` answers `{"ok":true,"paused":true}`, and the next read says paused. **It takes any value as yes or no**: `{"paused":"yes"}` paused it (`bool(body.paused)`), so gtmworks sends only a boolean. `POST /api/curator/run` answers `{"ok":true,"pid":…,"name":"curator-run"}` at once and runs in the background. Seconds later `last_run_at` holds its time. A run does not resume a paused curator. |
| M4 | **Yes.** After a Run that called the memory tool, the graph's one memory node had `timestamp` 1797658333: epoch seconds, 3 s after the Run began (the note file's time plus its index, `agent/learning_graph.py` 180). A Skill's node takes its last use or its file's time (line 118). |
| M5 | **No.** `POST /api/curator/run` with no `?profile=` answers `400 "… requires an explicit profile: this backend serves several profiles …"`. gtmworks always names the Agent's own profile. |

# 3. What gtmworks does with it

- **How its memory works**, on the Agent's Memory tab. It reads the five keys through `lib/engine-settings.mjs`, and an
  Administrator changes each through the one write path for an Engine setting (`POST /api/agent-settings`).
- **Long-term memory**, on the same tab. It shows every provider the Engine finds with its readiness. A ready one is
  used with one press, and the built-in notes alone are always offered. A provider's fields are its non-secret ones.
  Its key is kept in Settings › Tools' keys › Memory, so the tab shows only whether the key is set.
- **Tidying Skills**, on the Agent's Learning tab. It shows the curator's state, when it last ran and its thresholds.
  An Administrator pauses, resumes or runs it, each one Company log row (`log_engine_setting` is an Owner's). In a chat
  `/curator` is a Manager's too (`lib/engine-commands.mjs`); the tab follows once a Manager's act has its log row (#3736).
  Pinning, unpinning, archiving by hand and restoring a Skill are `hermes curator pin|unpin|archive|restore`
  (`hermes_cli/curator.py` 680-698), with no route on the management listener, so the tab draws a pin and does not change it.
- **What it learned, and when**, on the Learning tab. It is the learning graph's nodes in time order. A note is forgotten
  on the Memory tab; a step is not undone from the timeline yet (`DELETE /api/learning/node`, #3707's note for Omar).
