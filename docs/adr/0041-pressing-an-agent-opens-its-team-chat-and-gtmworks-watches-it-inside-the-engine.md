---
status: accepted
date: 2026-11-30
---

# Pressing an Agent opens its team chat, and gtmworks watches it as a viewer inside the Engine

Omar's decisions of 2026-11-30 (vault decision 0097, a grill of seven questions after the probe [team-chat-viewer](../engine-probes/team-chat-viewer.md)). It supersedes items 3 and 7 of [ADR 0037](0037-an-agents-team-chat-is-the-engines-bot-chat.md) and its rejected option "the team chat as what opens when an Agent is pressed". Items 1, 2, 4, 5, 6 and 8 of ADR 0037 stand.

Nothing here is built yet. The code, `GLOSSARY.md` and the tests describe today's product until the spec lands; its tickets change the entries Team chat and Conversation in their own pull requests.

"Viewer" has two meanings in this record. The Role **Viewer** is a Member who reads and never writes (`GLOSSARY.md`). An **Engine viewer** is Hermes's word for a client attached to a session's event stream. They are named in full wherever both could be meant.

## Context

- Omar asked for the team chat to work as Hermes Desktop's Bot Chat does: pressing a Bot opens its Bot Chat, a separate chat is opened with a pen, and the chat shows the Steps of a turn and can stop it.
- ADR 0037 item 3 kept a Member's private Conversation as what opens, because what is written in front of the team cannot be taken back, and said making the team chat the default later is easy.
- ADR 0037 item 7 accepted a team chat with no live Steps and no Stop, on the probe's finding that a Bot Chat turn's Run streams only its end, and asked both of Hermes's maintainers.
- The probe of 2026-11-30 found where they are on the pinned Engine (v0.23.0):
  - the Engine runs a Bot Chat turn in the chat's own queue and publishes every Step on the session's event stream; the Run that carried the message is told only how the turn ended;
  - an Engine viewer attached on the gateway's socket is sent those Steps as they happen, for a turn started on the Run API;
  - that Engine viewer's `session.interrupt` stops the turn; the Run's own Stop cannot;
  - a turn runs with no Engine viewer, and one that attaches mid-turn is sent the rest;
  - the gateway's socket is on loopback inside the Engine's container. Hermes's own door for a client on another machine, its Webapp, is behind a person's sign-in and refuses the Engine's key.
- The same Engine viewer is what a question or a permission request of a team chat turn waits for ([bot-mode](../engine-probes/bot-mode.md), question 7). #1052 found that gtmworks's connection to the management listener is not one, and left the fallback undecided. Until now the team chat said that none of the three works there.
- gtmworks's plugin already runs inside each Engine, with a route on the management listener ([ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)).

## Decision

1. **Pressing an Agent opens its team chat**: the Agent's face in the sidebar and its row in the Agents list. The "Chats" entry of the sidebar opens the main Agent's team chat.
2. **A pen opens a new private Conversation with that Agent.** It is always shown in the team chat's header beside the Agent's name, and on the Agent's face in the sidebar under the pointer. The pen at the top of the sidebar stays a new private Conversation with the main Agent.
3. **The sidebar's "Team chat" section goes.** The mark that something new arrived moves onto the Agent's face. "All conversations" and the recent chats stay, and hold the person's private Conversations only.
4. **While a Member has a team chat open, gtmworks is an Engine viewer of it, through its plugin inside the Engine.** One route of the plugin attaches to the chat with the Engine's own gateway client and carries the session's frames to gtmworks, which shows them to every Member on that chat. With nobody on the chat gtmworks holds no connection, and the Engine's own behaviour stands.
5. **The team chat shows a turn's live Steps and has Stop.** The line that sent a Member to a private Conversation for them goes.
6. **A question or a permission request of a team chat turn shows in the chat and is answered there**, on that same connection.
7. **Any Member who may write stops a turn or answers.** The first answer settles a prompt. The chat says who stopped and who answered; gtmworks keeps that as it keeps who wrote a message, and nothing else.
8. **A Member with the Role Viewer reads the team chat and its live Steps.** No composer, no Stop, no answering, no pen.
9. **A message is still sent as a Run on the Run API.** Its `delivery_id` is what links a message to the Member who wrote it (ADR 0037 item 2).
10. **Files in the team chat are part of the same spec.** Its first ticket asks the pinned Engine whether a Bot Chat turn takes a file with a message; if it does not, the question goes back to Omar.
11. **It is judged by two numbers** on the Company whose Members use it most, two weeks after it ships: the share of Members' messages to Agents written in team chats against private Conversations, and the number of team chat turns stopped.

Technical calls of the grill, told to Omar:

- Making an Agent stays in an Administrator's private Conversation with the main Agent. The plugin's tool works only in a session marked as an Administrator's, and a team chat is shared.
- A turn the Engine stopped leaves the Engine's own line as the Agent's message ("Your request was not processed. Send it again if you still want me to carry it out."). The chat draws who stopped it beside that.
- A Member who opens the chat mid-turn joins it. The Steps before they arrived are read from the session, where a turn is already read.
- The plugin's route leans on Engine internals (`hermes_cli.gateway_client`, `hermes_cli.gateway_runtime`). Each bump of the Engine pin runs the probe again.

## Considered options

- **Keep the private Conversation as what opens.** Rejected by Omar's request. The chat's own line and its composer say that the team reads it.
- **Wait for Hermes to send live events and honour Stop on a Bot Chat's Run** (ADR 0037 item 7). Rejected: they already exist for an Engine viewer, and there is no date for the Run.
- **Hermes's Webapp as the way in**, with no code inside the Engine. Rejected: it needs a wildcard bind on the Engine, which the sandbox's network would reach, a second listener, and a person's sign-in held by a server. Measured: it refuses the Engine's key.
- **Send the message through the Engine viewer too**, in place of the Run. Rejected: the Run's `delivery_id` is how a message gets its writer's name.
- **Only the sender, a Manager or an Administrator stops a turn.** Rejected: no problem has happened, and a Member who sees a turn going wrong could not stop it ([ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md)).
- **"New chat with this Agent" in a right-click menu**, as Hermes Desktop has it. Rejected: it is hidden, and absent on a touch screen.
- **Files in the team chat later.** Rejected: a first door that takes no file sends a Member back to a private Conversation.

## Consequences

- What a Member types after pressing an Agent is read by the team. A private word takes one more press, on the pen.
- The plugin grows by one route that holds a connection open. A fault in it is inside the Engine, with the limits ADR 0039 names.
- gtmworks stores two more facts about people: who stopped a turn and who answered a prompt.
- A question asked while nobody is on the chat is still declined at once, and a flagged command still waits the Engine's window and is refused.
- The requests ADR 0037 made of Hermes's maintainers for live events and Stop are withdrawn. The wake of its item 6 is still asked.
