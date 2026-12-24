# What becomes of an App's sign-in after it is made?

Measured on 2026-12-24 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out, with
gtmworks's plugin mounted as an install mounts it. Nothing of production was touched, and no real vendor was asked.

Run it again with `sh docs/engine-probes/app-life/run.sh` (about twenty minutes: it waits as a person and as a gateway do). It exits non-zero when an answer is not as recorded. The vendor
is `app-life/vendor.mjs`, which behaves as each kind of vendor does by a word in the App's address: a refresh token that
works once, one whose second use ends the whole sign-in, none at all, a client secret, a registration refused in each way.
Access tokens live 8 s. Every step is gtmworks's own driver (`lib/engine/`).

Run on the plugin from before these fixes, the answers under "Before" are what the same steps gave.

## K. What each kind of vendor comes to

Started, approved, then tested at once and after each of three renewals.

| Kind of vendor | Answer |
| --- | --- |
| Keeps its refresh token; gives a new one each time; wants a client secret each time; gives a refresh token only for `offline_access` | `connected` through every renewal. The Engine asks for `offline_access` where the vendor's metadata lists it, and sends the secret it was given at registration. |
| Gives no refresh token | `connected` until the access token ends, then `attention` |
| Gives a refresh token but does not say when the access token ends | The same: the Engine renews only a token it knows has ended, never on a 401 |
| Form-encoded token answer | Not signed in: the Engine reads JSON only ([app-box](app-box.md), B9) |
| Registers only a loopback way back | `redirect`: started again with one (ADR 0084) |
| Registration answers 403 or 404, asks for a client with a secret, or has no address at all | `registration` |
| Its document answers 500, or its registration answers a page | `other` |
| Answers nothing for 60 s, or cannot be reached | `silent` |

Before, a 403 and a missing registration address read `other`, so the page said "Try again in a few minutes" of an App that can
never be connected, and a sign-in the Engine ended itself was said to be refused by the vendor.

## C. A client the Company made at the vendor

The Engine's catalogue has one such App, Asana, whose vendor registers nobody: its entry names a client and its secret, and
`redirect_host` and `redirect_port`, a port of the Engine's own machine.

| Question | Before | Now |
| --- | --- | --- |
| Signed in to with gtmworks's own way back? | Never finished: with a port named, the Engine listens there and not to the answer handed on to it (`tools/mcp_oauth.py`, `_configure_callback_port`) | `approved`, and `connected` after a renewal with the secret |

## P, W, T, M. A person at the vendor

| Question | Before | Now |
| --- | --- | --- |
| Pressed again with the first window still open? | `busy`, for five minutes | The new one starts, the first has ended |
| Four seconds after a cancel, then the vendor's answer ten seconds later? | Refused with `CancelledError`, or `expired` | `approved` |
| Refused at the vendor? | Told after some six seconds: the Engine begins it three times more | Told at once |
| **Another App tested while a person is at the vendor?** | **Their answer is `expired`** | `approved` |
| Six minutes at the vendor, Apps tested all the while? | `expired` | `approved` |
| Twelve windows open? | The ninth is refused | All start, and the first can be finished |

The cause of the second, the fourth and the fifth is one. Every test of an App, and every sign-in that ends, stops the loop
all of the dashboard's connections run on, unless a server is there or being made (`tools/mcp_tool_loop.py`,
`_stop_mcp_loop`), and cancels what runs on it. The Engine's own sign-in does not say that it is one. gtmworks tests every App
of a Company each time its page opens. The plugin now names an open sign-in in the Engine's own list of connections being
made (`_server_connecting`), which is what `_stop_mcp_loop` asks.

## H. A sign-in begun again and left

A and B share a sign-in that works. A new one is begun in A and its window closed.

| Question | Before | Now |
| --- | --- | --- |
| Do both go on through the next renewal? | A does; B's is refused | Both |
| And after a restart in the middle? | **Neither, for good** | Both `connected`; no file of the one left half way |
| Finished by the other Agent instead? | | Both on the new one |

The Engine begins a sign-in by removing the profile's files (`_run_dashboard_mcp_oauth`: `manager.remove`, whose log line is
`OAuth tokens removed for …`) and puts them back only where it finds none. By then the new registration has written a client,
so it put nothing back. Meanwhile A renewed what it had in memory, for a client that was no longer the one on disk. The plugin
now runs the Engine's own sign-in in a folder of its own (`mcp-tokens/shared/apart/`) and moves its files into place
once it has finished.

## O. A vendor's bad hour

| Question | Answer |
| --- | --- |
| Renewals answered 500, then well again? | `attention` meanwhile, and both Agents connected again within six minutes with nobody pressing anything: the Engine keeps the sign-in and looks again every five minutes |
| A renewal the vendor made and whose answer was lost? | Gone, where a refresh token works once: the Engine holds the used one. Only the vendor could forgive it |

## L. An App turned off, removed, or its Agent deleted

A and B share one sign-in of `off`; A alone has `gone`; C and D share `del`. Each has called its App, so the gateway holds
it. The access tokens end, `off` is turned off for A, `gone` is removed and C is deleted. The vendor ends a whole sign-in
when a used refresh token comes again, as RFC 9700 (4.14.2) has it.

| Question | Before | Now |
| --- | --- | --- |
| Is a token in A's profile four minutes later? | Yes: a live one of `gone`, access and refresh | No |
| Does B, which kept `off`, still have it? | No: the vendor refused its next renewal and every one after | Yes, none refused |
| D, beside the deleted C? | Yes | Yes |
| `off` turned on again for A? | `attention`, as the sign-in was gone | `connected`, with no new sign-in |

The Engine goes on holding an App that left a profile's settings, in the gateway until it next compares them (some two
minutes) and in the process of the private chats until the Agent's next turn. As it lets the App go it says so to the
vendor, and with the access token ended it renews first. `invalidate_if_disk_changed` (`tools/mcp_oauth_manager.py`) keeps
what is in memory when the token's file is gone, so it renewed with the refresh token the other Agents share and wrote the
answer in the profile. The empty sign-in gtmworks's plugin now leaves there (`app_sign_ins.py`, `_empty`) is a file that
changed: it is loaded, holds nothing to renew, and names a client, so none is registered either.

The run:

```
K keep: ["connected","connected","connected","connected"]
K rot: ["connected","connected","connected","connected"]
K offline.rot: ["connected","connected","connected","connected"]
K secret.rot: ["connected","connected","connected","connected"]
K norefresh: ["connected","attention","attention","attention"]
K noend.rot: ["connected","attention","attention","attention"]
K form: "failed"
K loop: "redirect"
K shut403: "registration"
K gone404: "registration"
K nodoor: "registration"
K wantsecret.rot: "registration"
K html: "other"
K few: ["connected","connected","connected","connected"]
K slow: "silent"
K torn: "other"
K nobody: "silent"
C a client of the Company's own, then a renewal: ["approved","connected",0]
P pressed again with the first still open: ["started","failed"]
P four seconds after a cancel, then the vendor's answer ten seconds later: ["started","approved"]
P once more, refused at the vendor: ["started","failed"]
P and again, approved: "approved"
W six minutes at the vendor, Apps tested all the while: "approved"
T another App tested meanwhile, then the vendor's answer: ["connected","approved"]
H left half way: the Agents go on through a renewal: [[true,true],["connected","connected"]]
H and after a restart in the middle: [["connected","connected"],[true,true],true,0]
H finished by the other Agent instead: [["connected","connected"],0,0]
M twelve windows open, an App tested, then the first one finished: [12,["connected","connected"],"approved"]
O renewals refused with 500, then well again, within six minutes: [["connected","connected"],[true,true]]
O a renewal the vendor made and whose answer was lost: ["attention"]
L tokens in the Agent that lost them, four minutes later: [0,0]
L the Agent that kept the App, and a call of it: ["connected",true,0]
L the App of an Agent beside a deleted one: ["connected",true,0]
L turned on again: [true,"connected",true]
every answer is as recorded
```
