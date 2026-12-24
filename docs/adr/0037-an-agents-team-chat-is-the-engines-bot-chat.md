---
status: accepted, partly superseded by ADR 0041
date: 2026-11-29
---

# An Agent's team chat is the Engine's Bot Chat

> Partly superseded by [ADR 0041](0041-pressing-an-agent-opens-its-team-chat-and-gtmworks-watches-it-inside-the-engine.md) (Omar, 2026-11-30): item 3 is superseded, pressing an Agent opens its team chat and a pen opens a private Conversation; item 7 is superseded, the team chat shows live Steps and has Stop, because gtmworks watches the chat as a viewer inside the Engine, and nothing is asked of Hermes's maintainers for them. The other items stand.
> Item 6 and its consequence are partly superseded by #1128 (spec #1124, decision 0098, Omar 2026-12-01): an Agent does a task in the chat, a Card is made only when a person asks for one or a Card needs more Cards, and in a person's private Conversation the Agent does the job itself, with sub-agents if it needs them. The team chat stays how an Agent messages another Agent.

Omar's decisions of 2026-11-28 (vault decisions 0088 and 0089, a grill of five questions after the probe of #969). It changes item 6 of [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md), where an Agent only makes a Card for another Agent, and item 4 of [ADR 0036](0036-the-move-onto-hermes-ends-at-a-count.md) for this one feature.

Nothing here is built yet but the first ticket of its spec (#1027), which adds an Agent's team chat. The rest of the code, `GLOSSARY.md` and the tests describe today's product until the spec lands; it adds the term Team chat in its own pull requests.

## Context

- Omar's idea, in his words: the Bot Chat he uses in his own Hermes, for a team. He asked whether "one owner" is not exactly what gtmworks solves.
- Hermes ships Bot Mode in the pinned Engine (v0.23.0). A Bot is a profile shown with a face and one permanent chat, its Bot Chat. A scheduled job can deliver its result into that chat, and Bots message each other from it with a tool, `message_agent`. Hermes's own page calls it "a UI over that primitive", with no extra storage.
- Three of its parts are the Engine's own way to do what the move onto Hermes takes out of gtmworks: the Good morning machinery, the Handover, and Channels.
- The probe ([bot-mode](../engine-probes/bot-mode.md), #969) ran it on the pinned Engine with no Desktop program, under an install's managed configuration:
  - the Engine's own routes mark a profile as a Bot, make its one Bot Chat and keep it;
  - a Run started in it is a Bot Chat turn, and two people's Runs at the same moment are queued, each turn whole;
  - the Engine keeps no person's name and does not tell the model who wrote; the stored message carries the Run's `delivery_id`;
  - a Bot Chat turn's event stream carries only its end, and Stop ends the Run while the turn still finishes;
  - a Routine made with `deliver: bot-chat` puts its result in the chat within about a minute, and the Agent answers it;
  - `message_agent` is delivered and answered, because its delivery runs on the Engine and not in the Work sandbox; on v0.23.0 nothing then woke the Agent that asked, and since v1.1.0 the Engine does.
- Group chats of several Bots were measured on 2026-11-20 (vault decision 0058) and stay parked: one human actor, six members, a fixed number of continues.
- The Good morning machinery and the Handover are the last two features of ADR 0033 item 6 still running; tickets #927 and #928 are held for this decision.

## Decision

1. **Each Agent has one team chat, and it is that profile's Bot Chat in the Engine.** Every Member who may talk to the Agent reads all of it and writes in it. gtmworks keeps no message of it.
2. **gtmworks keeps who wrote.** One small row for each message a person sends, the Run's `delivery_id` and the Member, because the Engine keeps no person's name. The name shows over every message. The name is also written at the head of the text the Agent receives, so the Agent knows who is speaking, as the Engine itself does for a message from another Agent.
3. **A Member's own Conversation stays the default.** Pressing an Agent opens the Member's private Conversation, as today. The team chat is a fixed entry above that Agent's Conversations.
4. **A Routine may send its result to its Agent's team chat.** Each Routine has a switch for it, off unless a person turns it on. Each result sent makes the Agent answer it, which is one more model reply for each run.
5. **Good morning is a Routine of the main Agent with that switch on.** Its own machinery goes: the Conversation opened for each Member, the card, the lease and the copies of Routine results.
6. **Agents message each other from their team chats**, with the Engine's own `message_agent`, and the message and its reply show to the team in both chats. A Card stays the way for work that needs a record, and it is the only way from a Member's private Conversation, where the Engine does not offer the tool. The Handover goes. gtmworks started the asking Agent again when the reply landed (#1031) until the Engine did so by itself: that part went with Hermes v1.1.0 (#4864). In its place gtmworks's plugin tells the Engine when a person wrote, because the Engine now ends an exchange between Agents at four messages and starts the next one at a person's.
7. **The team chat has no live steps and no Stop.** The screen says the Agent is writing and the reply arrives whole. A private Conversation keeps both. Both are asked of Hermes's maintainers, with the wake of item 6.
8. **It is built as the last piece of the move**, before any other new feature (ADR 0036 item 4), because without it the Good morning machinery and the Handover have nothing to be replaced by.

Technical calls of the grill, told to Omar:

- gtmworks also keeps when each Member last opened each team chat, so the entry can show that something new arrived. It is about a person, as the first row is.
- The team chat is made when it is first needed (a Member opens it, a Routine's switch is turned on, or an Agent is messaged), not for every Agent at the update.
- Before the screens are built, the Engine is asked two more things the probe did not ask: what a Bot Chat turn does when the Agent asks a question or needs a permission, and what an Agent's message to a profile that is no Agent (the root profile, the Company's shared space) does.
- **No limit on which profile an Agent may message** (replaced on 2026-12-23 for the Engine's own profile, `@hermes`, by [ADR 0082](0082-an-agent-is-told-where-it-is-read-and-the-engine-itself-is-no-teammate.md)) (Omar, 2026-11-29; vault decision 0095; ADR 0020). Marking any profile makes the Engine's message tool live on the whole install, and no setting keeps the root profile or the Company's shared space out. Agents keep the Engine's full power, and no hook, gate or switch is added. The one harm that matters is closed by the Engine's own lock: the Company knowledge Skill is locked on the Company's shared space itself, as it is on each Agent's profile, so a turn started there cannot rewrite what every Agent reads (`docs/engine-probes/bot-mode.md`, question 9).

## Considered options

- **The team chat as what opens when an Agent is pressed**, as in Hermes Desktop. Rejected for now: what is written in front of the team cannot be taken back, and making it the default later is easy.
- **Every Routine's result into the chat.** Rejected: an hourly Routine would cost twenty-four more model replies a day with nobody choosing it.
- **Only a Card between Agents** (ADR 0033 item 6 as written). Rejected: every small ask between two Agents would be a Card on the board, and the Engine's own tool works.
- **Wait until Hermes sends live events and honours Stop in a Bot Chat.** Rejected: no date, and a Member who needs either has the private Conversation.
- **Build it after the move.** Rejected: the Good morning machinery and the Handover would stay until then, with their tables and worker loops, and the move would not reach its end (ADR 0036 item 3).
- **A group chat of several Agents and people on the Engine's rooms.** Not now: vault decision 0058's measurements stand.

## Consequences

- What a Member writes in a team chat is read by every Member who may talk to that Agent, and cannot be made private afterwards.
- gtmworks stores two facts about people for it and nothing about the chat itself.
- An Agent can ask another Agent directly only from a team chat turn: a Routine's result, another Agent's message, or a person writing there. In a private Conversation it makes a Card, for the Agent by the name people call it, and the result comes back there (#4787, `docs/engine-probes/ask-a-colleague.md`).
- A Routine sent to the chat costs one more model reply for each run.
- A turn in the team chat cannot be stopped and shows nothing until it ends.
- Each bump of the Engine pin runs the Bot Mode probe again; an Engine that wakes the asking Agent by itself, or sends live events, removes the matching part here.
