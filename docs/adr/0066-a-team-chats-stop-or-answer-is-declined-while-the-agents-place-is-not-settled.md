---
status: accepted
date: 2026-12-14
---

# A Team chat's Stop or answer is declined while the Agent's place is not settled

From ticket #3156, a finding of CodeRabbit's review of #3146. It changes #2957's tested choice: a Stop that read the Agent's
place before the Agent moved no longer asks the chat the Agent has now when the two reads overlap. It extends
[ADR 0041](0041-pressing-an-agent-opens-its-team-chat-and-gtmworks-watches-it-inside-the-engine.md) items 5 and 6 (a Stop,
and an answer to a question or a Permission request) and keeps ADR 0020's rule that a limit is added only after a real
problem.

## Context

- A watch is held on the Agent's place (its Engine and profile), and only a read that began after the watch's own latest read
  of that place answered may move it (#2957). A read of another place that overlaps the watch's own read is ambiguous: the
  Agent may have moved, and the watch's own read may be the older.
- #3122 records a read that confirms the watch's place so a Stop that read the place the Agent left between a move and a move
  back never moves the watch there.
- A Stop or an answer that arrives in that window was still sent: `interrupt`, `clarify` or `approve` reached the chat the
  watch held, which may be one the Agent had left. The live route's next check moves the watch, but it cannot take back an
  interrupt or a Permission decision. A finding of #3146 named it.

## Decision

1. **While the given place is another and its read overlaps the watch's own latest read, a Stop and an answer are declined.**
   Nothing is sent to any chat. `stopTeamChatTurn` and `answerTeamChatPrompt` answer `declined`, and the server's routes
   answer it `409` with the words `teamChatUnsettled`. The watch's own read is the newest start of any read of its place and
   the latest answer, so a read that began before an answered one never widens it back over a Stop older than that one.
2. **The page says it as a short try-again line beside the control**, in English and Arabic. The stop's line is the composer's
   error; the card's line is its own, and the person's answer stays in place to send again.
3. **The live route's next check moves the watch as it does today**, so the next press asks the chat the Agent has now.

## Considered options

- **Keep #2957's choice and send the Stop or the answer to the watch's chat.** Rejected: an interrupt and a Permission
  decision cannot be taken back, and the watch's chat may be one the Agent has left.
- **Move the watch to the given place in the ambiguous window.** Rejected: the given read may be the older, and the move would
  break every other reader's place.
- **Wait for the live route's next check before answering.** Rejected: the stop's route would hold a request for up to the
  check's interval (30 s), and the person would not know why.

## Consequences

- A person who presses Stop or answers in that window presses once more. The Agent's Turn or its question is not acted on
  by mistake.
- A Stop read that ended before the watch's latest read began is not ambiguous, and asks the watch's chat as before; a slow
  read of the watch's place that began before an answered one is recorded by its start, so it never makes that Stop ambiguous.
