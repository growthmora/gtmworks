---
status: accepted
date: 2026-12-23
---

# An App is connected in the chat where it was needed, and an Agent reports a fault of gtmworks itself

Omar asked for both on 2026-12-23 (#4561). It replaces the rule that an App is connected on the Apps screen alone, and what
[ADR 0043](0043-the-main-agent-manages-the-team-through-the-plugins-tools.md) and #1133 built around it: a sign-in only for an
App already on that screen, only in an Administrator's Conversation, finished through a link in the Agent's words.

Amended by #4586 (2026-12-24): the rule on an App's box, with the one on a file a person attached, is left out of a Routine's run,
where nobody presses a box and no message brings a file, so its length does not take the room of the Company's Skills.

Amended by #4563 (2026-12-24): the same box offers a Skill of the Skills hub (decision 9). The box's rule is left out of a
Routine's run too.

Amended by #4564 (2026-12-24): and a plugin of Hermes's own catalogue
([ADR 0087](0087-an-agent-offers-a-plugin-in-the-chat-and-one-that-breaks-is-switched-off.md)).

## Context

- An Agent that needed an App sent the person to another screen, and could not start on an App that was not there yet.
- Hermes already has the box. `manage_connections` opens one connection card and holds the turn until it is answered, and
  Hermes Desktop draws it. gtmworks answered it at once and drew nothing.
- Two things of that card do not fit an install: its own sign-in ends at the Engine's loopback, which a person's browser cannot
  reach, and it refuses an App the profile does not have.
- A Team chat has no Administrator's session to check. The press has one: the person's own.
- A fault an Agent met reached nobody. The repository is public, so a report must tell nothing of the people who met it.

## Decision

1. **The box is Hermes's own connection card, drawn in both kinds of chat.** The plugin writes the call so that the card waits
   for a press and contacts nobody before it (`gtmworks-plugin/app_box.py`). gtmworks keeps nothing for it: a box that was left
   is drawn again from the session's own step.
2. **Whoever writes, the Agent may open a box; only an Administrator connects.** The press runs the Apps screen's own connect
   (`/api/company-apps`), which checks the person's session. Anyone else reads who can press it.
3. **The same turn carries on.** Once the profile has the App on and its server answers, the plugin gives the card's approval
   itself. A box pressed after its turn ended sends one short message in the person's name.
4. **A key typed in the box goes to gtmworks's server and the Agent's profile**, and never into a message, a prompt or a log.
5. **Nothing reaches the Nous portal, as before** (#1361). A call that names an App gtmworks does not have is told so.
6. **GitHub joins the catalogue with a person's own fine-grained token.** Hermes asks a vendor's token endpoint with no
   `Accept` header and reads only JSON, and GitHub answers a form by default, so its sign-in cannot end on the pinned Engine
   (`docs/engine-probes/app-box.md`, B9). A token also lets the person give the least: chosen repositories, and an end date.
7. **An Agent reports a fault of gtmworks as an issue on gtmworks's repository, with that GitHub App.** gtmworks holds no key for
   it, so [ADR 0077](0077-screen-notes-stay-in-the-install-and-an-outside-assistant-files-them.md) stays as it is for Screen
   notes.
8. **What it writes there is checked in code before it leaves** (`gtmworks-plugin/reports.py`, `lib/agent-reports.mjs`): a
   Member's name, the Company's name, an email address, a phone number, a key or the install's own address is refused and named,
   so the Agent writes it again. `ready-for-agent` is refused too: it starts a build, and a page an Agent read must not. A check
   that cannot be made is a refusal. No other repository is checked for private details; what starts a build on one waits for an
   Administrator's press ([ADR 0089](0089-an-agent-asks-a-person-before-it-starts-a-build.md)).

9. **An Agent offers a Skill it is missing in the same box** (#4563, `gtmworks-plugin/skill_box.py`). Hermes's own request for
   one answers its Desktop alone (`docs/engine-probes/skill-box.md`, K1), so the plugin's tool opens Hermes's card instead,
   with a row of its kind `skill`.
   - The Agent names the Skill's id in the hub and nothing else. The Engine resolves what it does, its source and its check,
     and the card shows them to every reader before anything is installed. A web address is no id: Hermes would take it as a
     source the Agent wrote.
   - The press runs the Skills screen's own install (`/api/skill-hub`), which checks the person's session, installs for this
     Agent or for the whole Company and writes the Activity log. The plugin sees the Skill in the hub's own record, and the
     same turn carries on.
   - "Not now" from anyone who may write there closes the card, and the Agent does not offer that Skill again in that chat. The
     box stays, so an Administrator can still press it. Hermes's own record of the chat says what was passed over, so gtmworks
     keeps no list.

## Consequences

- The Administrator's mark on a session is for the team tools alone; Apps no longer need one.
- The check knows names, not meanings: a nickname, a customer's name or a picture passes it.
- A token cannot write to a public repository its owner has no part in. On somebody else's install the Agent gives the
  repository's new-issue page, filled in, as a link.
- Each bump of the Engine pin runs `docs/engine-probes/app-box/run.sh` again: the card, its actions and its events are Hermes's.
