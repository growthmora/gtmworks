# Can an Agent start connecting an App with Hermes's own `connections` tool, and a person finish it from a Conversation? (#1129, spec #1124)

**What gtmworks built on it changed on 2026-12-23 (#4561, ADR 0083):** the tool now opens a box in the chat that an
Administrator presses ([app-box.md](app-box.md)), so the relay and the link of section 4 are gone. The measurements below stand.
They are of `v0.23.0` and of the plugin before that change, which now answers the call itself, so this part runs only by its name.

**Yes for an App gtmworks already added to the Agent's profile, with one relay inside the Engine; no for anything else.**
Turned on as spec #1124 would turn it on, the tool is offered in a Run and in a Team chat turn. Asked to authorize an App
gtmworks added, it answers at once with the vendor's sign-in link, and the link brings the person's browser back to
gtmworks's own way back. But the Engine's callback route, where gtmworks hands the person's answer on, does not know the
tool's sign-in: the tool's flow waits in the gateway's own process, on a loopback receiver of its own. A route of
gtmworks's plugin that hands the answer to that receiver finishes it, and the Apps screen then reads the App connected.
Its tools reach that Agent's Runs on the gateway's housekeeping (62 to 123 s later in the runs here, with no
restart), not in the same session's next turn. On this Engine, with no route out, the tool installs
nothing new from a Conversation: a hosted connector needs the Nous portal, and a catalogue App it installs itself sends
the person's browser back to the Engine's own loopback. **With a route out the portal does not refuse** (section 7): the
Engine makes a guest Nous identity by itself and a hosted connector starts, so gtmworks's plugin refuses every call that
reaches the portal, by what the call asks for (#1361).

Measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out. Nothing of
production was touched.

Run it again with `sh docs/engine-probes/team-tools/run.sh connections` (about three minutes; the other three probes of #1129
are `sh docs/engine-probes/team-tools/run.sh`, about twelve, most of it waiting on the gateway's housekeeping). It stands up the throwaway Engine of
`docs/engine-probes/engine-stack/` with the install's managed configuration changed in the one way the spec would change
it (`connections` leaves `agent.disabled_toolsets` and joins both `platform_toolsets` lists), gtmworks's plugin mounted
as an install mounts it, the probes' own plugin (`team-tools/plugin/`) beside it, and a stand-in vendor
(`team-tools/vendor.mjs`) on the Engine's network. It prints the lines of section 5, exits non-zero when an answer
differs from the one recorded, and removes everything it made. The person's side of a sign-in is the probe itself: it
opens the vendor's page and follows its redirect, as a browser on another machine would.

# 1. The questions, and the pass rule written before the run

A row whose rule is "Recorded" is a question the issue asks as "what happens", with no yes or no: its answer is recorded and held on the next run.

| # | Question | Passes when |
| --- | --- | --- |
| C1 | Is the tool offered in a Run on the Run API? | `manage_connections` is in the tools the Run sends the model, or reachable through `tool_call`. |
| C2 | Is it offered in a Team chat turn? | The same, for a turn in the profile's Bot Chat. |
| C3, C10 | What do its hosted actions do with no hosted account? | Recorded as answered. A pass would be a hosted connector connected with no Nous account. |
| C4 | For an App already in the profile, what happens when the Agent asks to authorize it? | The tool answers in the Run with a sign-in link the Agent can give the person. |
| C5 | Where does the sign-in link or card go? | Recorded: the tool's answer, the Run's events, a card. |
| C6, C7 | Does a person finishing the sign-in complete the connection? | The person's browser, on another machine, comes back only to an address it can reach (gtmworks's way back), and the App then reads `connected`, with no step on the Engine's machine. |
| C7b | When can a Run call the App it connected? | Recorded: the same session's next turn, a new session, or the Engine's next start. |
| C8 | And an App with no way back of gtmworks's? | The same as C6: the browser comes back somewhere the person can reach. |
| C9 | What can `install` install with no hosted account? | Recorded. |
| C11 | Do its writes respect the managed configuration? | It writes only the App's entry and sign-in in the profile, leaves the entry gtmworks wrote unchanged, and the managed file and the offered toolsets do not move. |
| C12 | How does gtmworks's Apps screen then see the App? | The App reads `connected` for that Agent like any other, as the screen reads it (`readApps` with no test, then the card's own `testApp`). |
| C13 | And authorize again, in a Team chat? | Recorded. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| C1 | **Yes, listed directly.** `manage_connections` is in the Run's own tool list, not behind `tool_search` (a call through `tool_call` is refused: "a directly-listed tool, not a deferred one"). |
| C2 | **Yes, listed directly**, in a Bot Chat turn too. |
| C3 | **Refused here, for want of a route out; started on an install** (section 7). `status` is a hosted action: "Hosted connectors could not be set up. The Nous service couldn't be reached." The tool's gate (`tools/connectors/gateway/config.py`, `connectors_available`) offers it to a profile with no Nous identity because one "may be created", and the first hosted action tries to create a guest identity on the Nous portal. |
| C4 | **It answers at once with a link.** An App added as gtmworks adds one (`prepareServer`, OAuth, `oauth.redirect_uri` = gtmworks's way back), `{"action": "authorize", "connectors": [{"name": "probe-rot", "mcp": true}]}`: state `initiated` and a `connect_url` on the vendor's sign-in page whose `redirect_uri` is **gtmworks's way back**, the entry's own. A Run on the Run API has no card (`run_mcp_operation`, no `connection_callback`), so the tool answers with the link rather than waiting. |
| C5 | **In the tool's answer only.** The link is in the tool's answer in the session, for the Agent to give the person in its reply (the tool's note tells it to). The Run's events are `tool.started`, `tool.completed`, `message.delta`, `run.completed`: no link, no approval and no card. |
| C6 | **No.** The vendor sends the person to gtmworks's way back with `code` and `state`; gtmworks hands them to the Engine's `GET /api/mcp/oauth/callback/<App>` (`finishAppSignIn`), which answers 404 and gtmworks reads `expired`. That route looks only at the flows the Engine's dashboard started (`hermes_cli/web_routers/mcp.py`, `_mcp_oauth_flows`). The tool's flow is registered elsewhere (`tui_gateway/mcp_oauth_sessions.py`), in the gateway's process: the management listener is a separate process (`hermes dashboard` beside `hermes gateway run`). The App stays `attention`. |
| C7 | **Yes, through a relay in gtmworks's plugin.** The probes' plugin keeps, after the tool runs, the loopback port of the flow it left waiting (a `post_tool_call` hook in the gateway's process, `receivers.json` in the profile's plugin data); its route on the management listener (`GET /api/plugins/gtmprobe/oauth-relay/<App>?profile&code&state`, behind the Engine's key) hands the answer to that receiver over the container's loopback. A wrong `state`: the receiver answers 400 and the flow keeps waiting. The person's answer: 200, the Engine trades the code for a token and saves it in the profile, and the Apps screen reads `connected`. |
| C7b | **On the gateway's housekeeping, with no restart.** In the same session's next turn a Run calling `mcp__probe_rot__echo` gets "not a known tool name": on the no-card path the tool returns before the sign-in ends, and only a card's closing leaves a late connection for the session's next turn to adopt (`adopt_late_connections`). In a new session, tried every 15 s, the tool answered 123 s after the sign-in ended in the recorded run (62 s in another): the gateway reconciles each served profile's Apps with its config every housekeeping tick, every 60 s (`gateway/run.py`, `gateway/run_profile_reconcile.py` `_mcp_config_reconciler`). |
| C8 | **No.** An App put in the profile with no way back (the Engine's own route, no `oauth.redirect_uri`): the link's `redirect_uri` is `http://127.0.0.1:<port>/callback`, the Engine's loopback, and the person's browser gets `ECONNREFUSED`. |
| C9 | **Nothing here; a catalogue name only.** `install` takes a name of the Engine's catalogue (66 entries; it is what `/api/mcp/catalog` lists) and first reaches the vendor's own server: here `failed: Could not connect to 'klaviyo' ([Errno -3] Temporary failure in name resolution)`, as the probe's Engine has no route out. |
| C10 | **Refused here**, as C3: `connect` of a hosted connector (`gmail`) needs the Nous portal. With a route out it is carried out (section 7). |
| C11 | **Yes.** The profile's own keys besides `mcp_servers` were the same before and after every call of the tool (`model`, `model_context_length` and the `platform_toolsets: {}` the Engine's own route writes when gtmworks adds an App); the entry gtmworks wrote was unchanged; the managed file's hash unchanged; the offered toolsets still the managed list (`connections` in it, `browser` not). |
| C12 | **Like any other.** `probe-rot`, connected by the tool and the relay: `connected`. `probe-bare` (C8): `attention`. |
| C13 | **Connected, with no link.** Authorize again in the Team chat for an App whose saved sign-in works: `connected` at once, its tools named. |

# 3. Read, not run

- **A real vendor's catalogue install.** The Engine had no route out, so no catalogue App was installed. Read: for an
  OAuth entry with no setup values, `install` with no card starts the entry's own sign-in (`_install_now`,
  `start_install_oauth`), with the configuration built in memory and no `oauth.redirect_uri`, so its link comes back to
  the Engine's loopback, as C8 measured for an App with no way back. A `none` entry is saved after its server answers.
- **The Agent showing the link.** The fake model does not write a reply from a tool's answer. That the Agent repeats the
  link in its reply is the tool's own note to the model ("Show any connect_url to the user") and is checked by hand on RS
  Academy, not here.
- **What the tool's description steers the model to.** It says a bare name is a hosted connector and `mcp: true` an
  App; on this Engine, with no route out, every hosted action is refused (C3, C10). A model that reads "connect Gmail"
  calls the hosted side first. Read, not measured here; seen on the install (section 7).
- **The flow's time limit.** The tool's flow waits up to 300 s for the person (`DashboardOAuthFlow.wait_for_callback`),
  then fails; the tool's own operation deadline is 600 s (`deadline_at` in its answer). Not run.

# 4. Verdict for spec #1124

**`connections` on (#1133): build with these named changes.**

1. **The relay.** gtmworks's plugin keeps the loopback port of each sign-in the tool leaves waiting, by profile and App
   (a `post_tool_call` hook on `manage_connections` reading `tui_gateway.mcp_oauth_sessions`), and offers a route that
   hands a person's answer to it. Measured in C7, Engine-side: the probe called the relay itself. Without it, a person
   cannot finish a sign-in the tool started (C6). **gtmworks's end of it was built by #1133 and is run in the install
   proof (scripts/check-install-apps.mjs), never here:** its callback
   (`/api/apps/callback/<App>`, `finishCompanyAppSignIn` in `lib/company-apps.mjs`) hands an answer on only for an open
   sign-in row (`company_app_sign_ins`) of that App and that person, which names the Company and the Agent's profile.
   A sign-in the tool started has no such row. So #1133 also opens that row when it sees the tool's answer in a
   Conversation (the person, the Company and the Agent are the Conversation's), with the tool's flow marked as the
   plugin's, and the callback sends that row's answer to the plugin's relay instead of the Engine's callback.
2. **Authorize only an App gtmworks added.** The tool's link comes back to gtmworks only when the entry carries
   gtmworks's way back (C4, C8). An Agent that lacks an App not yet in its profile cannot install it from the chat with
   this tool; the plugin's section of its prompt tells it to `authorize` (with `mcp: true`) an App in its profile, and
   for anything else to ask an Administrator to add it on the Apps screen. Hosted connectors are not refused by the
   portal on an install (section 7): the plugin's hook refuses them (#1361).
3. **The App's tools reach the Agent's Runs within a few minutes** (C7b: 62 to 123 s here), on the gateway's housekeeping, with no
   restart. The plugin's answer to the person's sign-in says so ("ready in a few minutes"), or the plugin asks the gateway to
   reconcile that profile at once, as `servers.py` already does for #1108 (`reconcile_mcp_servers_with_config` inside
   the profile's runtime scope), measured in #1133.
4. Its writes respect the managed configuration (C11) and the Apps screen sees the App like any other (C12): nothing to
   change there.

# 5. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.132.10:8642/health 200
management: http://172.29.132.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-tools.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-12-01
--- connections: Hermes's own connections tool, on for every Agent
C1 offered in a Run: yes, listed directly | manage_connections is in the Run's own tool list, not behind tool_search
C2 offered in a Team chat turn: yes, listed directly | the Bot Chat turn's request offers 34 tools
C3 status with no hosted account: refused | Hosted connectors could not be set up. The Nous service couldn't be reached. Check your internet connection and try again.
C4 authorize an App already in the profile: initiated, link back to gtmworks's way back | the tool answers at once (no card on the Run API) with connect_url on the vendor's sign-in page; redirect_uri https://gtmworks.example/api/apps/callback/probe-rot
C5 where the sign-in link goes: the tool's answer in the session; not on the events; no card event | events: tool.started, tool.completed, message.delta, run.completed
C6 the person finishes through gtmworks's way back: no | the Engine's /api/mcp/oauth/callback/probe-rot finds no flow (gtmworks reads {"state":"expired"}): it knows only flows its dashboard started; App state attention
C7 the person finishes through a relay in gtmworks's plugin: yes | a wrong state: receiver 400; the person's answer: receiver 200; gtmworks's Apps screen then reads connected
C7b a Run then calls the App: on the gateway's housekeeping, no restart | within the gateway's housekeeping (123 s), no restart; the same session's next turn: {"error":"'mcp__probe_rot__echo' is not a known tool name. Deferred tools must be invoked through tool_call by
C8 an App with no way back: link back to the Engine's loopback; the person's browser gets ECONNREFUSED | redirect_uri http://127.0.0.1:33357/callback
C9 install with no hosted account: failed: the vendor's server is out of reach | the catalogue: {"none":66} entries; install takes a catalogue name only; the probe's Engine has no route out
C10 a hosted connector with no hosted account: refused | Hosted connectors could not be set up. The Nous service couldn't be reached. Check your internet connection and try again.
C11 its writes respect the managed configuration: yes | the profile's own keys besides mcp_servers before and after: [model,model_context_length,platform_toolsets] / [model,model_context_length,platform_toolsets]; the entry gtmworks wrote is unchanged: true; the managed file unchanged; offered toolsets web,terminal,file,code_execution,vision,image_gen,skills,todo,kanban,memory,session_search,connections,clarify,delegation,cronjob,computer_use,gtmprobe,gtmworks
C12 gtmworks's Apps screen: probe-rot connected, probe-bare attention | readApps on the main Agent: the App the tool connected is listed like any other
C13 authorize again in the Team chat: connected | an App whose saved sign-in works is connected at once, with no link
```

The lines of `sh docs/engine-probes/team-tools/run.sh` (all four parts on one Engine, in order: connections, copy, approval, delete; 11 min 39 s) that are this part's, on 2026-12-01. The addresses are the stack's own network's; a line longer than 700 characters is cut with `…`.

# 6. At each Engine pin bump

Run `sh docs/engine-probes/team-tools/run.sh connections` again before the release that carries the new pin. What #1133
would lean on, all Engine internals a bump may move: the tool's no-card answer and its `connect_url`
(`tools/connectors/mcp.py`, `_no_card_result`); the sign-in's redirect taken from the entry's `oauth.redirect_uri`; the
flow registry and its loopback receiver (`tui_gateway/mcp_oauth_sessions.py`, `tools/connectors/mcp_oauth.py`
`choose_callback_receiver`); the `post_tool_call` hook; the tool's gate offering it with no Nous identity
(`connectors_available`); the gateway's housekeeping reconciling a profile's Apps every 60 s. And, for the plugin's
refusal of section 7, read again in the new Engine's source: the tool's actions (`tools/connectors/targets.py`
`CONNECTOR_ACTIONS`, `MCP_ACTIONS`), that every hosted action first makes the guest identity (`managed.py`
`run_managed_action`, `managed_client`), and that an MCP action reaches the connector gateway only for a name neither in
the catalogue nor in the profile (`mcp.py` `validate_mcp_names`). A new action, or a new way an MCP action reaches the
gateway, is added to `lib/engine/gtmworks-plugin/connections.py` `refusal` and to
`tests/plugin-connections-hook.test.mjs`.

# 7. With a route out (#1361)

Sections 2 and 5 were measured on an Engine with no route out, where C3 and C10 read "The Nous service couldn't be
reached". An install has a route out, and there the hosted side works. Seen on 2026-12-04 on an install of
`ghcr.io/growthmora/gtmworks:main` with the pinned Engine, in one Run of a main Agent asked by an Administrator to
connect Canva: `manage_connections` `connect` `["canva_mcp"]` answered `status: initiated` with a `connect_url` on
`portal.nousresearch.com`; the profile held a Nous sign-in of kind `anonymous`, made by an earlier tool call ("Nous free
tier ready (identity minted)"). The connection was outside gtmworks: not on the Apps screen, no per-Agent switch, no
Activity log line, no way to remove it. Not repeated here: each try leaves an account on the Nous side.

Hosted connectors are locked (Omar, 2026-12-04, vault decision 0125). gtmworks's plugin refuses, in its `pre_tool_call`
hook, whoever asks, an Administrator included, every call the pinned Engine's source shows reaching the Nous portal
(read in `nousresearch/hermes-agent:v0.23.0`, `/opt/hermes/tools/connectors/`):

| Call | How it reaches the portal |
| --- | --- |
| `status`, and a call with no action (status is the default) | `managed.py` `run_managed_action` builds `managed_client(creates_guest=True)`, which calls `gateway/config.py` `ensure_guest_identity` (`ensure_portal_identity(explicit=True)`, a guest identity minted on the portal where the profile has none), then reads the connector gateway. |
| `display` | The same client, then the connector list. |
| `connect` | The same client, then `ConnectorClient.connections`: an authorization started on the portal, its `connect_url` on `portal.nousresearch.com`. |
| `reconnect` | The same as `connect`, with `reinitiate` (and `force`). |
| `rename` | `_rename_result`: the portal's own accounts (`portal_accounts`) and `PortalConnectorClient.rename_account`. |
| `install`, `enable`, `authorize` naming a server neither in the catalogue nor in the profile's `mcp_servers` | `mcp.py` `validate_mcp_names` asks `targets.py` `hosted_names`, which lists the connector gateway's connectors with the profile's Nous bearer, to say the name is a hosted one (how `canva_mcp` was named on the install). |

A bare name (no `"mcp": true`) is a hosted target whatever the action. So the hook lets no call through as it was written: one
that names Apps gtmworks offers, or the profile has, is written again as the box (`"mcp": true` for each), and every other is
answered with the truth about the Agent's own Apps (`lib/engine/gtmworks-plugin/app_box.py`, `connections.py`). Held by `tests/plugin-connections-hook.test.mjs`. Hermes's
tool, its hosted connectors and the portal are not changed.
