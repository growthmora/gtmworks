# What becomes of an App's sign-in after it is made?

Measured on 2026-12-24 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out, with
gtmworks's plugin mounted as an install mounts it. Nothing of production was touched, and no real vendor was asked.

Run it again with `sh docs/engine-probes/app-life/run.sh`. It exits non-zero when an answer is not as recorded. The vendor
is `app-life/vendor.mjs`, which behaves as each kind of vendor does by a word in the App's address: a refresh token that
works once, one whose second use ends the whole sign-in, none at all, a client secret, a registration refused in each way.
Access tokens live 8 s. Every step is gtmworks's own driver (`lib/engine/`).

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
L tokens in the Agent that lost them, four minutes later: [0,0]
L the Agent that kept the App, and a call of it: ["connected",true,0]
L the App of an Agent beside a deleted one: ["connected",true,0]
L turned on again: [true,"connected",true]
every answer is as recorded
```
