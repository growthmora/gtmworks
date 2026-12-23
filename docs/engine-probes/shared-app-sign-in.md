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

S8 found a fault while it was built: the worker of an ended sign-in goes on for some seconds, and where it finds no file it
writes back those it read before it began (`hermes_cli/web_server_mcp.py`, `_run_dashboard_mcp_oauth`). The plugin removes
them once that worker has ended.

The run:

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
