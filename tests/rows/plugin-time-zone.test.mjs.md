file: `plugin-time-zone.test.mjs`
promise: #1245: a time zone written for an Agent reaches its next Run with no Engine restart.
promise: The plugin's rule section, imported with a stand-in `hermes_time` that caches a profile's zone by its config path as the pinned Engine does: the zone cached before a write is still the cached one after it, rendering the section for a new session's prompt clears it so the zone just written (or none, when cleared) is read, the `pre_llm_call` hook clears it at a turn's start in a session that goes on, and a clock that cannot be imported or cleared still leaves the rule in the prompt.
runtime: 0.1 s
also guarded by: docs/engine-probes/settings-schema/write-run.sh (W4 and W5 on the pinned Engine, zone to zone)
decision: new
