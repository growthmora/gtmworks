# What does the Engine give an Agent's Tools and safety settings? (#3707, slice 4)

**The approval policy, the safety keys and the web search backend are the Engine's own settings, scoped to one
profile.** The approval policy and safety keys are written through `PUT /api/config`, lists included, and saved as sent.
The web backend is picked through the Engine's own picker route, which names each backend, whether it is ready and what a
search resolves to now. gtmworks keeps nothing of them.

Measured on 2026-12-19 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins. The Engine ran unmodified on a throwaway stack whose network has no route
out, with the install's managed configuration (`scripts/engine-managed.yml`) and gtmworks's plugin. The probe makes one
profile, writes seven of its settings, picks its web search backend and reads its egress status. It writes no key and
starts no Run.

Run it again with `sh docs/engine-probes/tools-safety/run.sh` (about two minutes). `PROBE_KEEP=1` leaves the stack up.

# 1. The questions

| # | Question |
| --- | --- |
| T1 | Are `approvals.mode`, `approvals.deny`, `approvals.cron_mode` and `approvals.denial_breaker_threshold` settings the Engine describes and keeps, the `deny` list included? What does the managed configuration hold? |
| T2 | Are `security.redact_secrets` and `security.website_blocklist.enabled` and `.domains` described and kept? |
| T3 | What does the web backend picker answer, what does a pick write, and what does a search resolve to? |
| T4 | Is there an egress route beyond a status read? |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| T1 | **Yes.** The schema describes `approvals.mode` as a `select` of `manual`, `smart` and `off` (fresh: `smart`), `deny` as a `list` (fresh: `[]`), `cron_mode` as a `string` (fresh: `deny`; the Engine reads `deny` or `approve`, `config_defaults.py` 1650-1686) and `denial_breaker_threshold` as a `number` (fresh: `3`; 0 never stops). Each write answered `200 {"ok":true}` and was saved as sent, `["rm -rf *","git push --force*"]` included. The managed configuration holds `approvals.unattended_mode` and `approvals.single_query_mode` at `approve` for every Agent (ADR 0040): a Run with nobody there is not asked first, whatever the mode. |
| T2 | **Yes.** `security.redact_secrets` is a `boolean` (fresh: `true`), `security.website_blocklist.enabled` a `boolean` (fresh: `false`) and `.domains` a `list` (fresh: `[]`). `false`, `true` and `["example.com","*.onion"]` were each saved as sent. Every other `approvals.*` and `security.*` key stays gtmworks's own (`ownedPrefixes`, `lib/engine-settings.mjs`). |
| T3 | `GET /api/tools/toolsets/web/config` answers `{providers, active_search_backend, active_extract_backend, search_via_nous, …}`. Each row is `{name, web_backend, capabilities, status, requires_nous_auth, env_vars, …}`. On a fresh profile with no key, three rows were `ready`: `Exa · Free (keyless)`, `Keenable · Free (keyless)` and `Parallel · Free (keyless)`. Several rows share one backend (a free and a paid tier). The Nous row needs a Nous sign-in, refused here (#1361). **A fresh profile resolves to `firecrawl`**, which no row made ready: with no key and no keyless tier answering (the stack has no route out), the Engine falls back to Firecrawl (`tools/web_tools.py` `_get_backend`, line 115). `PUT /api/tools/toolsets/web/provider {provider:"Exa · Free (keyless)", capability:"search"}` answered `200 {"ok":true,…}` and saved `web.search_backend: exa`. The next read resolved to `exa`. |
| T4 | **No.** `GET /api/egress/status` answers one masked text: `Enabled: no … Scope: Docker backend only in this release`. Setting up, starting and stopping the proxy are command-line only (`subcommands/egress.py`). The proxy limits only the `docker` terminal backend, and the Agents work through `ssh` (ADR 0018). |

# 3. What gtmworks does with it

- **When it asks first**, on the Agent's Tools tab: the mode (ask every time, ask when it looks risky, never ask, after a
  confirmation), the never-run list and when repeated refusals stop the Agent. What a Routine does with nobody there was a
  choice here until #5582, and is now held at `approve` with the two others ([command-approval](command-approval.md)).
  It reads them through `lib/engine-settings.mjs`. An Administrator changes each through the one write path for an Engine
  setting (`POST /api/agent-settings`), lists included. The held `unattended_mode` is named with its decision.
- **Safety and network**, on the same tab: hiding secrets in what it writes, and the sites it never opens. The list and
  its switch are written together, and an empty list turns it off.
- **Web search uses**, in Settings › Tools: the backends the main Agent's profile can search with now, by the Engine's own
  row names, applied to every Agent at once (`lib/web-search.mjs`, `lib/company-apply.mjs`). A backend the Agents hold that
  is not offered, the Firecrawl fallback included, is named as not offered now.
- **Held:** connecting a live Chrome and the browser login vault work only through the Engine's `browser` toolset, off for
  every Agent (ADR 0042). The code-work commands run `git` and `gh` on the Engine's disk, not in the work sandbox (ADR 0018).
- **Waiting on the Engine** (asked on #3707 for Omar): egress (T4) and file checkpoints (socket methods on a live session,
  over the Engine's disk). They stay Partly until the closing slice. The emergency stop waited too until #5938 built the Pause
  ([agents-pause](agents-pause.md)).
