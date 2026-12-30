# Can an App be connected by a box in the chat, with the same turn carrying on? (#4561, ADR 0083)

**Yes, in both kinds of chat, on Hermes's own connection card and with its code unchanged.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it, the fake model of `engine-stack/`
and the stand-in vendor of `team-tools/`.

Run it again with `sh docs/engine-probes/app-box/run.sh` (about a minute). An answer other than the recorded one exits non-zero.
Nothing in it reaches GitHub or another vendor.

## 1. The answers

B13 was added on 2026-12-24. B1 to B6 and B13 were asked twice, in a private Conversation and in a Team chat, with the same answers.

| | Question | Answer |
| --- | --- | --- |
| B1 | What does the Agent's call do? | It opens one card for the App and the turn waits. The vendor is asked nothing and the profile keeps nothing. |
| B2 | And once the App is signed in from gtmworks? | The card closes by itself (`all_resolved`), the same turn gets the App's tools, and its next call uses them. |
| B3 | An App with a key? | The same, once the plugin has the turn read the profile's keys again (section 2). The key is in no event of the chat. |
| B4 | An App that works already? | It answers `connected`, with no press. |
| B5 | "Not now"? | `connection.respond` with `continue`, or the watch's `connection`, closes the card (`continue`); the turn goes on, told that this was the person's answer. |
| B6 | A service gtmworks has no App for? | No card, and the Agent reads which Apps there are. |
| B7 | A run nobody watches (the Run API)? | No card and no wait; nothing is left in the profile. |
| B8 | Is the typed key in a log? | No. |
| B9 | A sign-in at a vendor that answers as GitHub documents it? | It fails (section 3). |
| B11 | Nobody presses? | The card closes by its time (`deadline`) after a minute and a half, not the Engine's ten minutes; the turn goes on, told the box stays. |
| B12 | A sign-in that began and takes longer? | The card keeps the Engine's ten minutes from the moment the profile holds anything of it. |
| B10 | A report on gtmworks's own repository, through the App `github`? | One that names a Member, or carries `ready-for-agent`, is refused before the App's server is asked. The same words about nobody go. Another repository is not checked. |
| B13 | Two Apps on one card, one connected? | `connection.update` brings the whole card at each change, with no `settled_by`: that App `initiated`, then `connected`, the other still `pending`, and the turn waits on (#4832). |

## 2. How the card is held open

- `manage_connections` opens a card for a session with a page on it (`tools/connectors/turn.py` `connection_surface`), and holds
  the turn for ten minutes at most (`tools/connectors/run.py`, `operation.py`). Its wait reads `deadline_at` at each look, so
  the plugin shortens it to ninety seconds and gives it back once a sign-in or a key begins (#4665).
- A press gives the profile links to the Company's shared sign-in before there is one ([shared-app-sign-in.md](shared-app-sign-in.md)),
  so most lead nowhere until it finishes. The watch of #4665 stopped at the first such link, and the press was never seen:
  `deadline`, `not_connected`. The probe signed in on Hermes's own route, which makes no link, and did not see it. Since
  2026-12-24 it presses as gtmworks does (#4927).
- Of its actions, `enable` alone waits for a press and contacts nobody before it. The plugin writes each call that names an App
  so (`gtmworks-plugin/app_box.py`).
- Since v1.1.0 a turn holds the profile's keys as they were when it began (`agent/secret_scope.py`). A key pressed in while the
  card is open is in none of them, so Hermes judged the App another connection than the one that had just answered and took its
  tools away again (`tools/mcp/`, `_register_connected`): the card said connected, and the next call found no such tool. The
  plugin has Hermes read them again, with its own `refresh_installed_secret_scope`, before it gives the card its approval (#4864).
- `validate_mcp_names` refuses a name the profile does not have. So an App that is not there yet is written, switched off and at
  an address of nobody's, until the card is open, and then taken out.
- The card's own sign-in ends at the Engine's loopback ([connections-tool.md](connections-tool.md), C8), which a person's browser
  cannot reach. So the press is gtmworks's own connect, and the plugin gives the card its approval once the server answers.

## 3. GitHub's sign-in

GitHub's guide for hosts of its MCP server says it takes no client that registers itself. With an App registered by hand the
sign-in still cannot end: the Engine sends the token request with no `Accept` header and reads the answer as JSON alone (B9),
and GitHub documents a form-encoded answer unless JSON is asked for. A renewal is asked the same way. So GitHub is connected
with a fine-grained token. One `Accept: application/json` in Hermes would open the sign-in.
