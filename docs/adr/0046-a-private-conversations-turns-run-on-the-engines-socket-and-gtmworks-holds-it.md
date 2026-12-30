---
status: accepted
date: 2026-12-04
---

# A private Conversation's turns run on the Engine's socket, and gtmworks holds it

Omar's decisions of 2026-12-04 (vault decisions 0127, 0128 and 0129, a grill of eight questions after the probe [conversation-socket](../engine-probes/conversation-socket.md), #1313). It supersedes, for private Conversations only:

- what is left of the engine contract of [ADR 0009](0009-conversations-run-on-engines-behind-one-engine-contract.md) for a Conversation's turn: its start with an idempotency key, its read, its Steps, the answer to its question, the choice on its Permission request and its stop are no longer a Run's;
- item 3 of [ADR 0031](0031-one-way-to-the-engine-and-one-run-lifecycle.md), "the worker alone follows and closes", where it covers a Conversation;
- the option [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) rejected "for now": sending a chat turn the way Hermes Desktop does, over `/api/ws`.

Amended by #4476 (2026-12-25): the Team chat has "/" too, run on its Bot Chat through gtmworks's plugin; item 8 stands for the rest ([ADR 0090](0090-slash-in-a-team-chat-runs-on-its-bot-chat-and-leaves-out-what-does-not-fit-a-shared-chat.md)).

A Card's Run, a Routine's Run and a Team chat turn stay as they are. The one transport and the one handle of ADR 0031 stay.

Built by spec #1460: every Company's private Conversations run on the socket since #1511, which removed the per-Company switch and the Run code of private Conversations.

## Context

- Omar's yardstick is Hermes Desktop's power (vault decision 0108), and everything it has comes to gtmworks (0110). Hermes Desktop drives every chat over the management listener's JSON-RPC socket. Of the 289 inventoried things gtmworks lacks, 105 have that socket as their first link; the first heading, "The Conversation itself", holds 100 things in seven groups.
- Today a message in a private Conversation is a Run. The web process starts it and follows it while the person's page is open, and the worker looks at held Runs once a minute. The Run API carries a question and a Permission request and nothing else of that list: no steer, no session model, no commands, no usage read-out, and a Step with the tool's raw name only (#1329).
- The probe, on the pinned Engine (v0.23.0), unmodified:
  - gtmworks opens the socket with the key and the path it already uses for the Screen. No new secret.
  - A turn's events each carry a sequence number, and the missed ones are replayed after a dropped socket (`session.events.since`).
  - A session made on the socket is stored where a Run's is and reads back through the same route. gtmworks's plugin gate held on a socket turn as on a Run.
  - **Whoever starts a turn owns it.** A session the socket made refuses a Run (409). A Run's turn cannot be stopped or steered from the socket. A model set on the socket is not the next Run's. An approval is asked only of a socket attached at that moment, and with none attached its tool does not run.
  - A session a Run made is resumed by the socket and takes its next turn there, so a Conversation made before the move carries on.
- Read in the pinned Engine's source on 2026-12-04:
  - a live Step event carries Hermes's own plain label for the call when it has one (`tui_gateway/tool_progress.py`), so #1329 rides on the socket;
  - a message sent while a turn runs is queued by the Engine itself (`tui_gateway/methods_prompt.py`), but text messages merge into one Turn, nothing lists, edits or removes one, and Stop clears it ([ADR 0049](0049-the-queue-of-waiting-messages-is-held-in-the-persons-browser.md));
  - a running turn whose socket is gone is interrupted only after 600 seconds with no activity (`tui_gateway/server.py`), so a restart of gtmworks does not end it;
  - the socket's command list holds 138 pairs that run without passing through the Agent, so the plugin's gate does not see them. Among them are commands that update or restart Hermes, send a debug report out of the install, or open Nous's billing.

## Decision

1. **A private Conversation's turn runs on the Engine's socket**, started, followed, steered, answered and stopped with the socket's own methods, as Hermes Desktop drives a chat. It is not a Run.
2. **gtmworks holds the socket itself.** One server process of gtmworks holds one socket for each Engine, at all times, not the person's page. It declares that it answers the Engine's requests, so a turn's Steps, question and approval are followed with no page open. After a drop it resumes the session and replays what it missed by sequence number. A person's page reads the turn from that process on gtmworks's own web server, as the Screen's stream is carried ([ADR 0060](0060-gtmworks-carries-the-screens-live-stream-on-its-own-web-server.md)), and never opens the Engine's socket. (Amended by [ADR 0081](0081-the-right-to-act-for-a-running-turn-passes-between-two-web-processes-that-both-follow-it.md): a second process may follow the same sessions beside it; only one acts.)
3. **First content still does not wait on the socket** ([ADR 0030](0030-a-screen-never-waits-on-the-engine.md)). A Conversation opens on its session's last messages through the read it uses today; the live turn arrives after, as its own part, and the last good read stays when the Engine does not answer.
4. **gtmworks still stores nothing Hermes keeps** ([ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md)). The queue of waiting messages is the Engine's (amended by [ADR 0049](0049-the-queue-of-waiting-messages-is-held-in-the-persons-browser.md): it is held in the person's browser until each message is handed to the Engine). The row gtmworks keeps for a Conversation stays about people: whose it is, and what that person pinned or left unread. An unsent draft is kept in the person's browser only.
5. **The gate adds the socket's commands.** Every built-in command of the Engine has a written Role in one file, by the rule of vault decision 0111: whoever writes in the Conversation, Manager and up, Administrator only, or refused for everyone. Refused for everyone are the commands that break gtmworks, spend money or send data out of the install. A command on a setting family still locked stays hidden until its own group opens the lock. Skills and a plugin's commands are open to whoever writes. A command with no written Role is not shown and not run, and a check fails at a pin bump while one exists.
6. **A person's page reaches only what that person may use.** The page names a Conversation and an act; gtmworks checks the person, their Role and that the Conversation is theirs, then calls the socket. No socket frame and no method name is passed through from a browser. (Amended by [ADR 0072](0072-an-administrator-reads-every-conversation-in-their-company.md): a Conversation is its owner's or any Administrator's of its Company; a Manager is not one.)
7. **The move is one way.** It is switched on for the test Company first. When the spec's seven tasks pass there it opens for every Company and the Run code of private Conversations is removed. No second path is kept.
8. **The Team chat is not moved by this.** It runs on the messaging gateway's Bot Chat, another channel, and keeps [ADR 0041](0041-pressing-an-agent-opens-its-team-chat-and-gtmworks-watches-it-inside-the-engine.md) and a spec of its own, built after this one. What is screen work (a formatted reply, copy, the kept draft, paste, the fold of a long message) is built once and shows in both.

## Considered options

- **Keep turns on the Run API and use the socket only for what needs no turn** (the commands list, the usage read-outs). The probe's own recommendation, and the smaller change. Rejected by Omar (vault decision 0127): Stop from the socket, steering, Hermes's labels on live Steps, a session's model and "for the rest of this Conversation" come only with turns run on the socket, and on the Run API each arrives only when Hermes adds it there.
- **Keep both paths behind a switch.** Rejected: two lifecycles to prove at every pin bump, which is what ADR 0031 was written to end.
- **The person's page opens the Engine's socket through gtmworks, as the dashboard's sockets are carried.** Rejected: a turn's approval would wait on an open page, and the gate would have to read every frame instead of naming the acts it allows.
- **Show Hermes's command list as it is.** Rejected: it would put updating Hermes, Nous's billing and approval mode "Off" in every Contributor's box.

## Consequences

- gtmworks is tied closer to the pinned Engine. The socket is the wire of Hermes's own Desktop, generated from its code at each release, not a published API. At each pin bump the probe is run again and its lines compared, and the commands check of item 5 is run.
- After the move opens for every Company there is no way back by release: an older build cannot continue a Conversation the socket made.
- A turn's live read no longer depends on an open page, and the worker's once-a-minute look at held Runs goes for Conversations.
- An approval with nobody answering still counts as no after the Engine's own limit (`approvals.timeout`, 300 seconds by default).
- A Conversation's sessions run in the Engine's dashboard process (`source: tui`), not in the process that serves Runs. Its load under several Conversations at once is measured in the spec's first ticket.
- For a while the private Conversation has commands, steering and a queue and the Team chat, the first door since ADR 0041, has not.
- Four inventoried things that need git or the terminal inside the Work sandbox (`@git`, the pull-request tag, `/rollback`, `/review`) wait for that lock's own group (vault decision 0129).
