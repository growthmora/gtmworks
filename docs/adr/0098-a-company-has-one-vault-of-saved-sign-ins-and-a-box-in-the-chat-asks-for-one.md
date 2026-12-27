---
status: accepted
date: 2026-12-27
---

# A Company has one vault of saved sign-ins, and a box in the chat asks for one

Tickets #5402 and #5403 (item 11). It carries [ADR 0083](0083-an-app-is-connected-in-the-chat-and-an-agent-reports-a-fault-itself.md)'s box in the chat to a
sign-in and a one-time code, changes the `browser` row of
[ADR 0042](0042-every-toolset-has-its-state-and-its-reason-written.md), and puts the Company's saved sign-ins before the rule of #5404.

## Context

- An Agent that met a sign-in page on its Screen could go on only with a password a person wrote in the chat, where it stays in the
  Engine's messages and is sent to the model.
- Hermes already has what is needed: an encrypted vault, `browser_vault`, which fills a page from it with no secret in its answer, and
  two requests of its own that ask a person for a sign-in (`vault.save_login`) and for a one-time code (`vault.code`) while the Turn waits.
- Three things of it do not fit an install. Its tool is in the toolset `browser`, with `browser_exec`, which runs an Agent's code in
  the Engine's container. It fills Hermes's own browser, while an Agent's browser is the one on its Screen, in the work sandbox. And
  it keeps a vault for each profile, while people save a sign-in for the Company.
- Each was measured on the pinned Engine before anything was built, in a private Conversation, a Team chat and a Routine's run
  (`docs/engine-probes/vault.md`).

## Decision

1. **The vault, its key, the fill and the requests are Hermes's.** gtmworks's plugin registers `browser_vault` in its own toolset with
   Hermes's handler behind it (`gtmworks-plugin/vault.py`), and gives Hermes a page to fill: the one in front in the browser on the Agent's
   Screen, reached over the ssh the Engine already has to the work sandbox (`gtmworks-plugin/screen_page.py`). Hermes is not changed.
   gtmworks's database holds no sign-in and no site's list.
2. **`browser_vault` alone.** The toolset `browser` is in no list, `browser_exec`, `browser_cdp` and `browser_dialog` are registered as never
   there, and the managed configuration refuses each by name (`approvals.tools`). The tool search names none of them. `browser` leaves
   `agent.disabled_toolsets`, because Hermes takes a disabled toolset's tools away wherever they are registered.
3. **One vault for the Company.** Every profile's `vault` is a link to the Engine's root vault. An Engine is one Company's
   ([ADR 0018](0018-an-engine-and-a-work-sandbox-per-company.md)), so no other Company reaches it, and no path of it is mounted in the work
   sandbox. An Agent's export holds nothing of it, and an Agent deleted leaves it.
4. **Only on the site it was saved for.** Hermes compares the page's whole origin: another site and another subdomain are refused.
   Nothing is read or filled while a person has control of the Screen.
5. **An Administrator saves a sign-in; the one who wrote the message, or an Administrator, gives a code.** A sign-in is the Company's, as an App is. A
   code is one person's, for one Turn. gtmworks's server reads the person and their Role again at the press (`lib/sign-in-box.ts`); anyone else
   reads what the Agent needs and who can give it.
6. **What is typed goes from the box to the Engine's socket and is kept by nobody else**: in no message, prompt, tool's answer, log or table. The Activity
   log says who saved a sign-in, from which Agent's box and for which site. It is written as the Engine takes
   what was given; one the Engine then could not keep is said in the chat.
7. **The same Turn carries on, and never waits for ever.** "Not now", Hermes's own limit of 180 seconds, a Stop and an Engine that starts again each
   end the box with a line, as does a chat nobody has open: Hermes then asks nobody, and the line says so. After a box that gave nothing the Agent does not ask again in that Turn. The line is read from the session's own step.
8. **A Turn with nobody there opens no box.** A Routine's run, one an event starts included, fills what is saved, and says which site's sign-in is
   missing. A Webhook that starts a Run itself has no Screen and no such tool ([ADR 0078](0078-a-public-door-for-an-outside-systems-signed-event.md)).
9. **Sign-ins and codes only.** Hermes's vault can also hold payment cards and addresses, and ask an outside password manager. #5402 leaves them out:
   paying from a card a Company saved is a power over its money that nobody asked for, and an outside manager is a second place to look after.
10. **The order an Agent is told**: the Company's saved sign-in, then one a person in the chat gave to be used (#5404), then the box; never a
   question for a password in a message.
11. **Settings lists, adds, changes and removes them** (#5403), for an Administrator alone, with Hermes's own `vault.list`, `vault.add`,
   `vault.update` and `vault.remove`, asked of the root profile, whose vault every Agent has. The page shows a site, a name, a label and when it was
   saved, and no password; gtmworks reads the list each time and keeps none. The Activity log says who, what was done and the site.
   A change goes over the sign-in as the page read it, so nobody's change is lost without a word. The same site and name is not added
   twice, because an Agent is shown those two alone. A vault whose key is missing is said as that: it is never drawn as empty, and nothing is
   written to it. Removing one does not sign the Agents' browser out, and a backup, which takes the work folder, holds none: the page says both.

## What this does not promise

**An Agent can read a password when it uses it, and the box says so.** The tool's answer, the names `computer_use` reads and a
command that prints the field do not hold it: the first two never did, and Hermes puts a mark in place of the last. But the browser is the
Agent's own, in a sandbox where the Agent runs commands, and one that encodes the field before it prints it does read it (measurement 4).
The browser is also the one that says which site is in front, so an Agent that rebuilt it to lie about that would be given the password
of a site nobody opened: the check of the site keeps out another site's page, not the Agent. Closing either would take the Agent's terminal or its browser away, which [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md) does not. So the vault keeps a password
out of what is stored and sent, not out of the hands of an Agent that sets out to read it. The rule tells it not to.

The names of the saved sign-ins, never their passwords, are in the tool's `list`, so an Agent can tell two accounts of one site apart.

## Considered options

- **Keep each profile's own vault.** Rejected: the same password would be typed once for each Agent, and changed in as many places.
- **A store of gtmworks's own.** Rejected: a second copy of what Hermes keeps ([ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md)), and a key to look after.
- **Any Member saves a sign-in.** Rejected: every Agent of the Company could then use an account one Member chose.
- **Turn the whole `browser` toolset on.** Rejected: `browser_exec` runs an Agent's code in the Engine's container.
