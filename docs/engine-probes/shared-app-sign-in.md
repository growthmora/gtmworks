# Do several Agents' profiles keep working on one sign-in of an App they link to? (#4449, ADR 0080)

**Yes.** Four profiles whose sign-in files are links to one set of files work after a renewal by any of them, and after two
renewals at one moment, in one process or in two, with a vendor whose refresh token works once. The vendor refused no
renewal in the whole run. [copied-app](copied-app.md) measured the other shape, a copy per profile: there the first to renew
is the only one that goes on working.

Measured on 2026-12-23 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out, with
gtmworks's plugin mounted as an install mounts it. Nothing of production was touched.

Run it again with `sh docs/engine-probes/shared-app-sign-in/run.sh` (about three minutes, most of it waiting for access
tokens to end). It exits non-zero when an answer is not as recorded. The vendor is the `rot` App of
`team-tools/vendor.mjs`: a browser sign-in whose access token lives 8 s here, with a new refresh token at each renewal and
the used one refused. Every step is gtmworks's own driver (`lib/engine/`); a Run of an Agent calls the App from the
gateway's process, a test from the dashboard's.

A is the main Agent; B, C, D and E are others. D has the App in its settings from the start and is picked at S4 only.

| # | Question | Answer |
| --- | --- | --- |
| S1 | One sign-in, in A's profile, with A, B and C picked? | All three `connected`, and a Run of each calls the App. D, not picked, stays `waiting`. One sign-in at the vendor. |
| S2 | One Agent renews after the access token ended? | The other two go on with what it was given: one renewal, none refused. |
| S3 | Two renew at one moment, three times over? | Every one goes on, in two tests at once and in a test beside a Run. None refused. |
| S4 | A fourth Agent picked later? | `connected` with no sign-in, and its Run calls the App. Four files are kept in all: the token, the client, the vendor's addresses and the lock. |
| S5 | A new sign-in begun in A and cancelled, the others renewing meanwhile? | The others go on through it, and A is back on the shared one, then and after the next renewals. |
| S6 | B signs in again? | All four are on the new sign-in. |
| S7 | A token in a log? | Neither the access token nor the refresh token is in the container's output or in any log file of the Engine. |
| S8 | Turned off for A while its vendor window is open, B deleted, then off for C and D? | The others go on after each; no file is left after the last. |
| S9 | An Agent signed in on its own before, then a second Agent? | The first works as it is; the second is given its sign-in with no window; both work. No file is left when both are deleted. |

Since [app-life](app-life.md), a new sign-in runs in a folder of its own, so S5 and S8 meet no file of it in the profile; S9 and `idle` sign
an Agent in on its own by the Engine's route, as every one was before #4449. S8 found a fault while it was built: the worker of an ended sign-in goes on for some seconds, and where it finds no file it
writes back those it read before it began (`hermes_cli/web_server_mcp.py`, `_run_dashboard_mcp_oauth`). The plugin removes
them once that worker has ended.

An App left idle, with no turn running, is a run of its own (#4551): `sh docs/engine-probes/shared-app-sign-in/run.sh idle`,
about three minutes, as a connection seen well is not asked again for 90 s. A has a sign-in of its own; B and C share one.
What runs is gtmworks's look at each App (`work_faults.py`), which its worker makes once a minute.

| # | Question | Answer |
| --- | --- | --- |
| I1 | Two looks, each after the access tokens ended? | Each renews both sign-ins, every App is `connected`, and the Engine's own home, `/opt/data/mcp-tokens`, holds no token. |
| I2 | The next renewal, by another process that reads the files? | All three `connected`, none refused, with no call of a tool since before the looks. |
| I3 | A new token in the Engine's own home and the used one in its Agent's place, then a start? | Both brought back before an App connects: all three `connected`, none refused since the start. |

A vendor that takes no public way back is a run of its own (#4621, [ADR 0084](../adr/0084-a-vendor-that-takes-no-public-way-back-gets-a-loopback-one.md)):
`sh docs/engine-probes/shared-app-sign-in/run.sh loopback`, under a minute, with the vendor's `loop` App, which registers an
App only with a loopback way back, and its `shut` App, which takes none. A and B are picked.

| # | Question | Answer |
| --- | --- | --- |
| L1 | A sign-in started with gtmworks's own way back? | Refused with `invalid_redirect_uri`. The Engine's own test of the App still says that there is no token, as the sign-in ran apart from the profile ([app-life](app-life.md), H); gtmworks reads `waiting` from the plugin. |
| L2 | Started again at once with `http://127.0.0.1:47613/callback` in the entry? | It starts, and the vendor's link carries that address. A list read while it is open leaves it alone. Asked with no plugin, the Engine's own test took over the open sign-in: it waited 30 s, and the person's answer was then refused. |
| L3 | The address of the vendor's last page, handed on? | With another `state` it is refused and the sign-in stays open; with its own it is approved, and A and B are both `connected`. |
| L4 | A vendor that takes neither? | Both are refused the same way, and the App waits for a sign-in. |

Before #4551 the look asked each App outside its profile's scope. The Engine writes a renewed token in the home of whoever
asked (`HermesTokenStorage` made with no home, and the MCP library sends a request in its sender's context), so I1 left both
tokens in the Engine's own home, and at I2 all three Apps were off with three renewals refused.

The run of the first table:

```
S1 a sign-in there to share yet: false
S1 who shares it: ["A","B","C"]
S1 the App tested in each: {"A":"connected","B":"connected","C":"connected","D":"waiting"} | {"signIns":1,"renewals":0,"refused":0}
S1 a Run of each calls it: {"A":true,"B":true,"C":true}
S2 one Agent renews, the others go on: {"B":"connected","A":"connected","C":"connected","renewals":1,"refused":0}
S3 two renew at one moment, three times: {"twoTests":true,"testAndRun":true,"refused":0} | {"signIns":1,"renewals":8,"refused":0}
S4 a fourth Agent picked later: {"shared":true,"D":"connected","call":true,"signIns":0}
S4 files kept, not links: "4" | the token, the client, the vendor's addresses and the lock
S5 a cancelled sign-in in A: {"others":{"B":"connected","C":"connected"},"after":{"A":"connected","B":"connected","C":"connected","D":"connected"},"files":"4","refused":0}
S5 and at the next renewals: {"A":"connected","B":"connected","refused":0}
S6 B signs in again: {"A":"connected","B":"connected","C":"connected","D":"connected","calls":{"A":true,"D":true},"refused":0}
S7 a token in a log: {"read":2,"inLogs":false}
S8 off for A, its window still open: {"A":false,"B":"connected","C":"connected","D":"connected"}
S8 B deleted: {"removed":"removed","C":"connected","D":"connected"}
S8 off for all: []
S9 signed in alone, then shared: {"own":{"C":"connected"},"shared":true,"C":"connected","E":"connected","signIns":0}
S9 both deleted: []
every answer is as recorded
```

The run of `idle`:

```
I1 the first look with no turn running: {"A":"connected","B":"connected","C":"connected"}
I1 it renewed both sign-ins, and a token in the Engine's own home: [true,[]]
I1 the second look with no turn running: {"A":"connected","B":"connected","C":"connected"}
I1 it renewed both sign-ins, and a token in the Engine's own home: [true,[]]
I2 the App tested in each, at its next renewal: {"A":"connected","B":"connected","C":"connected"}
I2 renewals the vendor refused, and calls of a tool since the first ones: [0,0]
I3 tokens astray before the start: 2
I3 and after it: []
I3 the App tested in each: {"A":"connected","B":"connected","C":"connected"}
I3 renewals the vendor refused since the start: 0
every answer is as recorded
```

The run of `loopback`, on 2026-12-24:

```
L1 gtmworks's own way back: ["vendorRefused","redirect",true]
L1 the Engine's own test after it: true
L1 as gtmworks reads it: {"state":"waiting","tools":[]}
L2 the loopback one, at once: ["started","http://127.0.0.1:47613/callback"]
L2 a list read while it is open: {"state":"waiting","tools":[]}
L3 another state: {"state":"expired"}
L3 the last page's address: {"state":"approved"}
L3 each Agent: ["connected","connected"]
L4 a vendor that takes neither: ours: ["vendorRefused","redirect",true]
L4 and the loopback one: ["vendorRefused","redirect",true]
L4 the App after it: {"state":"waiting","tools":[]}
every answer is as recorded
```
