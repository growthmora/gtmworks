# Can an Agent fill a saved sign-in on its Screen, and who can read it then? (#5402)

**Yes, with Hermes's own `browser_vault` and nothing of Hermes changed; and an Agent that sets out to read a password on the page can.**
Measured on 2026-12-27 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the
image `scripts/engine-template.yml` pins, as an install runs it: the managed configuration, gtmworks's plugin, the install's own work sandbox with the
Agent's browser on its Screen, and the fake model of `engine-stack/`. The first four are what the ticket asked for before anything was built.

Run it again with `sh docs/engine-probes/vault/run.sh` (about five minutes, three of them Hermes's own limit on a box nobody answers).
`probe.mjs` prints lines 1 to 8 and 11, and `chats.mjs` 9, 10 and 12. A verdict other than the recorded one exits non-zero.

| | Question | Answer |
| --- | --- | --- |
| 1 | Does a page backend of gtmworks's plugin reach the page in front on the Agent's Screen, over the Engine's own ssh to the work sandbox? | Yes. `save_login` asks for the sign-in, saves and fills it, `fill` fills it again by its handle, and the site receives the name and the password. |
| 2 | Is `browser_vault` offered while `browser_exec` is not? | Yes. The tool search answers `browser_vault` alone for `browser_exec`, `browser` and `cdp dialog`; the request to the model names no other tool of the toolset; `browser_exec` called by name "does not exist in this session", and through `tool_call` is "not available in this execution context". |
| 3 | Does every Agent of a Company read one vault, in Hermes's own store? | Yes. Each profile's `vault` is a link to the Engine's root one, a folder of mode 0700 with files of 0600. A second Agent, in a new Conversation, fills what the first one's box saved, and nobody is asked. The work sandbox has no path to it. |
| 3 | And an Agent exported or deleted? | Its export names no file of the vault, and the vault stands as it was once the Agent is deleted. |
| 3 | And a Routine's run, with nobody there? | It fills a saved sign-in. With none saved it asks nobody and is answered with the site whose sign-in is missing. |
| 4 | What can an Agent read after a fill: the tool's answer? | No password in it. |
| 4 | The picture of the Screen and the names `computer_use` reads there? | Neither holds it: the field is a password's, drawn as dots. |
| 4 | The page, by the browser's debugging port from the Agent's terminal? | **Yes, if it hides what it reads.** A command that prints the field gets `«redacted-vault-secret»` in its place, and one that encodes the field first is given it whole. |
| 5 | A one-time code? | It reaches the page, and is in no store. |
| 6 | On another site, or another subdomain? | Refused: `origin_mismatch`, and the site receives nothing. |
| 6 | While a person has control of the Screen? | Nothing is filled, read or asked. |
| 7 | A person who presses "Not now" (an empty answer)? | The tool is told so, and a second call in that Turn is answered without asking anybody. |
| 8 | Where are the password and the code once typed? | In no file, log or database of the Engine, no file of the sandbox, no command line of either, and no request to the model. The vault's own file is encrypted. |
| 9 | Does gtmworks's server hold the box in both chats? | Yes: on the Conversation's socket, and in a Team chat, whose Turn a Run begins, over the plugin's `team-chat-watch` route. What is typed is taken and the same Turn carries on. |
| 9 | And a Team chat no page has open? | No box: Hermes asks nobody, the Agent is told which site waits and for what, and the Turn goes on. |
| 10 | A box nobody answers? | It ends after 180 seconds, is told as late, and the Turn goes on. An answer after it is sent nowhere. |
| 11 | Does Settings reach the same vault, by Hermes's own `vault.list`, `vault.add`, `vault.update` and `vault.remove` (#5403)? | Yes, asked of the root profile. One saved in a chat is in the list, with no password in the answer; one added there is filled by an Agent with no box; after its password is changed the next fill has the new one, and its name and label stay; once removed, an Agent neither lists nor fills it, and the other of the same site stays. |
| 11 | A change over a sign-in someone changed meanwhile? | Refused by its `expected_revision` (5195), and nothing is written. |
| 11 | A vault whose key is gone? | Every call answers 5095, an add included; the encrypted file is not touched, and it opens as it was once the key is back. |
| 12 | The chat that opened the Screen's browser ends while another chat has a page in it? | The page stays, and `browser_vault` finds it (#5422). The browser runs in a session of its own (`sandbox/chromium`) and ends with the Screen. Before that, Hermes ended it with the chat (`termination_source: agent_close`) and the other chat was answered `no_page`. |

## What it means

- The box and [ADR 0098](../adr/0098-a-company-has-one-vault-of-saved-sign-ins-and-a-box-in-the-chat-asks-for-one.md) say that an Agent can read the
  password when it uses it. Hermes's mark covers a slip, not a command written to get round it, and closing that would take the Agent's terminal
  or its browser away.
- `browser` cannot stay in `agent.disabled_toolsets`: Hermes takes a disabled toolset's tools away one by one, whichever toolset
  they are registered in, and `browser_vault` with them. It is in no platform's list, its other tools are registered as never there, and
  `approvals.tools` refuses them by name.
- Hermes answers no reply to the answer of a request. gtmworks asks it something after it on the same socket, so a box whose time ended a
  moment before is told as ended and not as given.

## The commands

`fake-model.mjs` is told which tools to call, one line each, so an answer is never a model's choice. Line 1, in a Conversation:

```
CALL terminal {"command":"chromium http://shop.test/","background":true}
CALL browser_vault {"action":"save_login"}
CALL browser_vault {"action":"fill","handle":"vault_…"}
```

Line 4, from the Agent's terminal, over the port the browser of its Screen answers on (`vault/page.mjs`):

```
node page.mjs read       the page says «redacted-vault-secret»
node page.mjs encoded    the page says UHctMzhh…        (base64 of the password, whole)
```

Line 2: `CALL tool_search {"queries":["browser_exec","browser","run python in a browser","cdp dialog","vault sign-in"]}`,
`CALL browser_exec {"code":"print(1)"}` and `CALL tool_call {"name":"browser_exec","arguments":{"code":"print(1)"}}`.
Line 3: `ls -ld /opt/data/vault /opt/data/profiles/*/vault` in the Engine, and `find / -name vault.json.enc -o -name vault.key` in the sandbox.
Line 8: `grep -rlaF` for both words over `/opt/data`, both containers' logs, and `/work`, `/home/pn` and `/tmp` of the sandbox, with
`/proc/*/cmdline` and `/proc/*/environ` of both read every 20 ms while lines 1 to 7 ran.
