# An Agent's whiteboards on the pinned Engine (#5051, ADR 0092)

Measured on 2026-12-25 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`,
the image `scripts/engine-template.yml` pins, unmodified, with gtmworks's plugin mounted as an install mounts it. The app, the
worker and the database are this checkout's own, so a message goes from the browser through gtmworks to the Engine, the tool from
the Engine back to gtmworks, and the board to the page. Only the model is stood in for: each message carries the calls it would
have made.

`sh docs/engine-probes/whiteboards/run.sh` asks all of it again and exits non-zero when an answer is not as below
(`probe.mjs` beside it). What needs a work sandbox is the install proof's: `scripts/check-install-whiteboards.mjs`.

| Question | Answer |
| --- | --- |
| **B1. "Draw me a strategy for a coffee shop" in a private Conversation** | `whiteboard_make` made a board of 13 nodes, three levels under its topic. It is the writer's, private, its card is under the reply, and it opened beside the chat with no node over another |
| **B2. Every tool, every act** | `whiteboard_list` named it and `whiteboard_read` gave it as a nested outline with ids. One `whiteboard_change` of fifteen acts did thirteen (nodes added, one coloured, edited, moved, folded and deleted; a frame, a note in it, a shape, an arrow and an image; renamed; tidied) and refused two by themselves: sharing the board, with where the person does it, and a node that is gone. The same call with the same key changed nothing |
| **B2. An image read back** | It goes into the work folder through the work sandbox, for the Engine holds that folder read-only. This probe has no sandbox: the reading came back whole, with no file, and said so |
| **B3. While the Turn runs** | Both nodes were on the open board before the reply was there, with the Agent's name. The person renamed one of them in that time. One press on "Undo what Lead did" took the other away, kept the renamed one and left the Turn before as it was |
| **B4. A Team chat, one session for everybody** | The same request made a board as deep, the writer's own and private. The next message was another person's, and said it was the first person's: that board, and the one from the private Conversation, were not there for it (`whiteboardNotFound`), and a board it asked for was its own writer's, closed to the first person. The first person's next message opened theirs again |
| **B4. A sub-agent** | `delegate_task` leaves its sub-agent working in the background, after the Turn that sent it has ended. The Engine's `subagent_start` says which Turn sent it, before it waits for its place. It answers that Turn's person while the Turn runs, and reads their private board then; it answers nobody from the Turn's end on, however early or late its own first step came (#5277), so a private board is closed to it; the Agent itself reads the board and hands over what is needed |
| **B5. A Run no person's message started** | It read a shared board, found a private one closed, and the board it made is shared with the Company |
| **B6. Archive** | The Agent archived a board and could change it no more. It is still there for the person, who restores it or deletes it for good |
| **B7. The Task of a node (#5425)** | Asked on 2026-12-27. The Agent read a node by its id, made its Task by the Engine's own `kanban_create` with the key that reading gave, and joined it: the node keeps `task:default:<id>` and is read with the Task's title and status, with no key. A second Task for that node was refused (`alreadyJoined`), and so was a Task that is not there (`taskGone`). A person's press on the node answered the Agent's Task; on another node the person pressed first, and `kanban_create` with that node's key answered the person's |
| **B8. A Routine an Administrator let use one board (#5427, ADR 0100)** | Asked on 2026-12-27. Before it is given, the Routine's own Run is answered `whiteboardNotFound`. Given in the app, the same Run was told of the permission with the Administrator's words, read the private board and added to it, and its deletion was refused (`notAllowedHere`); a sub-agent it sent read the board too. A Routine that was not picked, another person's Team chat, a Run of the API, and the picked Routine started by a signed webhook event are each answered `whiteboardNotFound`. With one line of its instructions changed it is refused (`whiteboardRoutineChanged`), its row says so while the other Routine's holds, and the giver has one alert of each kind; allowed again it reads, and taken back it does not. The Activity log has one line for each Run that used it |

## A whole talk about a board (#5240)

Asked on 2026-12-26 on the same Engine, once in English and once in Arabic, each in a new private Conversation on a board of 100 nodes made
before it (a Goal, 5 Strategies, 20 Decisions, the rest Work and no level). Here nothing the model does was written beforehand: each request of the Engine's
was handed as it was to a language model, a Claude agent told only to answer as the model behind it.

| The person writes | Whiteboard calls | What came of it |
| --- | --- | --- |
| "what did we decide about the price, and why?" / «إحنا قررنا إيه في السعر، وليه؟» | 2: `whiteboard_list`, `whiteboard_read` with `find` | The price, with the reason that stands in the details alone |
| "Change the measure of that strategy to 40 a month" / «غيّر مقياس الاستراتيجية دي لـ 40 في الشهر» | 2: `whiteboard_read` with `id` and `since`, `whiteboard_change` with `old` and `new` | One line of eleven differs, 30 to 40, and nothing else on the board |
| The person renames two nodes by hand, then "go on from where we stopped" / «كمّل من مكان ما وقفنا» | 1: `whiteboard_read` with `since` | It says both new names beside the old ones, and what the first does to the price |

Three things were wrong in the runs before these and were changed for them: the first sentence of a tool did not say that what was decided stands on
whiteboards; what a node stands under was told with no id; and nothing told the Agent, where it would read it, that a person changes the board
between two messages. With a second board in the Company it searched both: 3 calls.

## A Decision looked over after work came back against it (#5243)

Asked on 2026-12-26 on the same Engine, in a new private Conversation, with the model stood in for as in #5240. A board holds an Agreed Decision, "Private
schools before the public ones". One of its reasons is that they pay the whole year in advance, and its "What would change our mind" is that half of those asked
cannot. The Task under it, on the Engine's own Kanban board, was then finished with a result: seven of ten cannot. The open page showed Needs a look
within one round of its read.

The person wrote "Look over our decision about private schools with me: does it still stand?". The outline said `needs a look: 1 Task came back since`; the read of
that one branch gave the whole result on its `|` lines. The Agent answered that it does not stand as written, named the result and who was asked, set it against
the three reasons (two hold; paying in advance does not) and against what would change their mind, proposed another reason for the same choice, and ended with a question
to the person. The board was as before, and the one mark on the Decision was the person's.

The run before it found a fault that no test had: the Task had no Agent, and such a Task is shown by who made it, which the database did not let the server read for
an Agent's call. The board said "a Task that could not be read now", and the model found the result only by looking through the Kanban board itself.
`tests/whiteboards-came-back.spec.ts` now has such a Task.

## What the Engine does that the tools are written for

- **It checks a call against the tool's schema first, and refuses the whole of it for one word outside an `enum`.** So `do` and
  `kind` are plain text in `whiteboard_change`'s schema: gtmworks refuses the one act, says why, and does the rest.
- **The plugin's tools are deferred** (`plugin-tool.md`, section 3): the model finds them by search and calls them through
  `tool_call`, so their descriptions, about 6,700 characters together (#5425), are in no request that does not ask for them. Until then
  it shows the first sentence of each, cut at about 80 characters: that sentence says what a board holds, or an Agent asked what was
  decided looks everywhere but on the whiteboards (#5240's first run).
- **A key is one Kanban board's.** `create_task` looks for it on the board it writes to, before its lock: a press and an Agent's
  `kanban_create` on two boards, or in the same instant, make two Tasks, and the node is joined to the first one joined (#5425).
- **A reply reaches the page before its Turn is in the session.** The probe waits for the session's own last row.
