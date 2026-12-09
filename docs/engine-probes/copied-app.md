# Does an App copied inside the Engine into a second profile work, and keep working after the first renews its token? (#1129, spec #1124)

**A header key and a command server's key: yes, for good. A browser sign-in: yes at first, and it keeps working only
when the vendor keeps its refresh token.** A copy of the App's entry, the keys its entry names and its sign-in files,
made by a tool of gtmworks's plugin from inside the Engine, works in the second profile at once (gtmworks's test reads
`connected`). A Run of that Agent, or of a new Agent made and given the Apps in the same call, can call a copy from the
gateway's housekeeping, with no restart: 93 to 217 s after the copy in the runs here. With a vendor that rotates its refresh token, the two profiles share one
refresh token: the first of them to renew keeps the App, and every renewal by the other is refused for good.

Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out. Nothing of
production was touched.

Run it again with `sh docs/engine-probes/team-tools/run.sh copy` (about seven minutes, most of it waiting on the
gateway's housekeeping; see `connections-tool.md` for the
stack). The stand-in vendor (`team-tools/vendor.mjs`) serves one App for each kind of sign-in gtmworks's Apps use:

- `rot` and `keep`: a browser sign-in (OAuth with discovery, dynamic registration and PKCE) whose access token lives
  20 s. `rot` hands out a new refresh token at each renewal and refuses the one used; `keep` keeps the same one.
- `header`: a header key, added as gtmworks adds one (`prepareServer`, `auth: header`), so the entry names
  `${MCP_APP_HEADER_API_KEY}` and the key is in the profile's `.env`.
- `command`: a command server whose entry's env names `${PROBE_CMD_KEY}` and whose key is in the profile's `.env`, as
  gtmworks keeps one (ADR 0038). It runs in the Engine (`team-tools/command-server.py`), not in the Work sandbox over ssh:
  the reference is filled the same way, without the ssh hop.

The two browser sign-ins are made as gtmworks makes one (`startAppSignIn`, the person on the vendor's page,
`finishAppSignIn`). The copy is made by the probes' plugin tool `probe_copy_app` in a Run of the main Agent: the App's
`mcp_servers` entry into the other profile's `config.yaml`, the `.env` lines its entry names, and
`mcp-tokens/<App>.json`, `.client.json` and `.meta.json`. Its answer names keys and files, never a value.

# 1. The questions, and the pass rule written before the run

A row whose rule is "recorded" is held to its recorded answer on the next run.

| # | Question | Passes when |
| --- | --- | --- |
| P1 | Can a plugin tool copy an App inside the Engine? | The copy is made from inside the Engine, and its answer names no value. |
| P2 | Does each copy work in the second profile? | gtmworks's own test (`testServer`) of each copy in the second profile reads `connected`. |
| P2b | Can a Run of the second Agent call each copy? | Each copied App's tool answers a Run of the second Agent; when, recorded. The rotating App is left to P3. |
| P3, P4, P5 | Does each copy keep working after the first profile renews its token? | Both profiles' copies of that kind read `connected` after both access tokens expired and the first profile renewed. |
| P6 | How does the Apps screen see the copies? | They are listed on the second Agent's Apps screen like any other. |
| P7 | Does an Agent given the Apps before its first Run call them? | Each copied App's tool answers its Run; when, recorded. |
| P8 | And an Agent made and given the Apps in one call, as the make tool would make it? | The same. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| P1 | **Yes.** `app-rot`, `app-keep`: the three sign-in files, no key. `app-header`: key `MCP_APP_HEADER_API_KEY`. `app-command`: key `PROBE_CMD_KEY`. |
| P2 | **Yes.** All four `connected` in the second profile, tested one at a time. (Four tests at once of servers new to a profile can each hit gtmworks's 10 s limit and read `failed`; the Apps screen tests each card on its own.) |
| P2b | **On the gateway's housekeeping, with no restart.** Right after the copy, a Run of the second Agent gets "`mcp__app_keep__echo` is not a known tool name". Tried every 15 s for up to 300 s, `app-keep`, `app-header` and `app-command` (with its key) answered 217 s after the copy in the recorded run (124 s in another), once the gateway's housekeeping, which runs every 60 s, reconciled the profile's Apps with its config (`gateway/run_profile_reconcile.py`, `_mcp_config_reconciler`). |
| P3 | **Only the first to renew keeps working.** After both access tokens expired, one profile's renewal got a new refresh token and the other's renewal of the same old one was refused (`invalid_grant`), at every later try. In the recorded run the main Agent renewed first and the copy went to `attention`; in an earlier run the second profile's gateway renewed first, at the Engine's start, and the main Agent's own App went to `attention`. Either can lose: the copy can take the App from the original. |
| P4 | **The copy keeps working.** `app-keep`: both profiles renew with the same refresh token. |
| P5 | **The copies keep working.** `app-header` and `app-command` have nothing to renew. |
| P6 | **Like any other.** The second Agent's Apps screen lists `app-command, app-header, app-keep, app-rot`. |
| P7 | **On the gateway's housekeeping, with no restart** (108 s). A profile made by the Engine's route and given `app-keep`, `app-header` and `app-command` before any Run of its own: its first Run gets "not a known tool name"; a later Run calls all three. |
| P8 | **The same.** The copy tool made the profile with the Engine's own `create_profile` and its Run key, as the make tool does, and gave it the three Apps in the same call: the same answer (124 s). |

# 3. Read, not run

- **Which real vendors rotate.** The stand-in shows both behaviours; whether a given vendor of gtmworks's catalogue (Meta
  Ads, Google Analytics, Odoo, the 66 entries of the Engine's catalogue) rotates its refresh token is the vendor's, not
  the Engine's, and is not measured here. OAuth 2.1 asks a public client's refresh tokens to rotate.
- **A vendor that detects reuse.** The stand-in refuses only the refresh token used. A vendor that ends the whole grant
  when a used refresh token comes back would end both profiles' App at the second renewal.
- **The Work sandbox's hop.** A real command server runs in the sandbox over ssh; the key reaches it from the profile's
  `.env` by the same `${...}` reference measured here (`lib/sandbox-command.mjs`).

# 4. Verdict for spec #1124

**Giving an App (#1135): build with this named change.** Copy the entry and its keys for an App signed in by a header key
or a command server's keys. **Give an App with a browser sign-in as its entry only, and start that Agent's own sign-in
for the Administrator**, as the spec's own fallback says, for every such App: a copied token keeps working only while
the vendor keeps its refresh token, gtmworks cannot tell which vendors do, and with one that rotates, the copy can take
the App from the main Agent (P3). The tool's answer says which Apps work and which wait for a sign-in.

A given App reaches the Agent's Runs on its next turn, an open Conversation included, with no restart: the give tool
asks the plugin to reload that profile's MCP servers (#2253, `servers.py`), and the tool's answer says so. Without the
ask, the Engine's own housekeeping reaches it within a few minutes (P2b), as measured in #1135.

**A made Agent starting with the main Agent's Apps (#1135): build as written**, with the same split and the same wait.
An Agent made and given the Apps in one call gets them from its next turn's reload; without the ask, from the gateway's
next housekeeping tick (P8). Its browser sign-ins wait for the Administrator's sign-in.

# 5. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.132.10:8642/health 200
management: http://172.29.132.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-tools.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-12-01
--- copy: an App copied inside the Engine into a second profile
P1 the copy inside the Engine: yes | app-rot: keys [] files [app-rot.json,app-rot.client.json,app-rot.meta.json]; app-keep: keys [] files [app-keep.json,app-keep.client.json,app-keep.meta.json]; app-header: keys [MCP_APP_HEADER_API_KEY] files []; app-command: keys [PROBE_CMD_KEY] files []
P2 every copy works in the second profile: yes | {"app-rot":"connected","app-keep":"connected","app-header":"connected","app-command":"connected"}
P2b a Run of the second Agent calls each: on the gateway's housekeeping, no restart | within the gateway's housekeeping (217 s), no restart; right after the copy: {"error":"'mcp__app_keep__echo' is not a known tool name. Deferred tools must be invoked through tool_call by ; then: {"raw":"<untrusted_tool_result source=\"mcp__app_keep__echo\">\nThe fo | {"raw":"<untrusted_tool_result source=\"mcp__app_header__echo\">\nThe  | {"raw":"<untrusted_tool_result source=\"mcp__app_command__echo\">\nThe
P3 a rotating vendor, once both have renewed: only the first to renew keeps working | the main Agent's app-rot connected, the second Agent's attention; at the vendor, renewals of the shared sign-in: ok rt-rot-2→rt-rot-1, ok rt-rot-1→rt-rot-3, ok rt-rot-c→rt-rot-a, ok rt-rot-3→rt-rot-b, ok rt-rot-a→rt-rot-7, refused rt-rot-c, ok rt-rot-7→rt-rot-8, refused rt-rot-c
P4 a vendor that keeps its refresh token, after the first profile renews: the copy keeps working | {"app-rot":"attention","app-keep":"connected","app-header":"connected","app-command":"connected"}
P5 a header key and a command server's key, later: the copies keep working | {"app-rot":"attention","app-keep":"connected","app-header":"connected","app-command":"connected"}
P6 gtmworks's Apps screen on the second Agent: app-command, app-header, app-keep, app-rot | the copies are the second Agent's own Apps, listed like any other; their cards' tests: {"app-rot":"attention","app-keep":"connected","app-header":"connected","app-command":"connected"}
P7 an Agent given the Apps before its first Run: on the gateway's housekeeping, no restart | within the gateway's housekeeping (108 s), no restart; its first Run: {"error":"'mcp__app_keep__echo' is not a known tool name. Deferred tools must be | {"error":"'mcp__app_header__echo' is not a known tool name. Deferred tools must  | {"raw":"{\"error\": \"'mcp__app_command__echo' is not a known tool name. Deferre
P8 an Agent made and given the Apps in one call: on the gateway's housekeeping, no restart | within the gateway's housekeeping (124 s), no restart; made: true; its first Run: {"error":"'mcp__app_keep__echo' is not a known tool name. Deferred tools must be | {"error":"'mcp__app_header__echo' is not a known tool name. Deferred tools must  | {"raw":"{\"error\": \"'mcp__app_command__echo' is not a known tool name. Deferre
```

The lines of `sh docs/engine-probes/team-tools/run.sh` (all four parts on one Engine, in order: connections, copy, approval, delete; 11 min 39 s) that are this part's, on 2026-12-01. The addresses are the stack's own network's; a line longer than 700 characters is cut with `…`.

# 6. At each Engine pin bump

Run `sh docs/engine-probes/team-tools/run.sh copy` again. What #1135 would lean on: where a profile keeps an App's entry
(`config.yaml` `mcp_servers`), its keys (`.env`, referenced as `${NAME}`) and its sign-in
(`mcp-tokens/<App>.json`, `.client.json`, `.meta.json`, `tools/mcp_oauth.py` `HermesTokenStorage`); and that a profile
reconciles a served profile's Apps with them on the gateway's housekeeping tick.
