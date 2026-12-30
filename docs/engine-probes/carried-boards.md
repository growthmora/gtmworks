# Do the lines a message's boards travel in reach the Engine as written? (#5173)

**Yes.** Measured on 2026-12-26 on
`nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin where the
template mounts them, and the fake model of `engine-stack/`. Run it again with
`sh docs/engine-probes/carried-boards/run.sh` (about a minute); an answer other than the recorded one exits non-zero.

A message carries the board open beside its chat, and the Tasks and nodes its person put into it, as lines after the person's words
(`lib/carried-boards.mjs`). A board's name and a node's words are anybody's who may write there, so a reference the Engine would open
(`@file:`, `@folder:`, `@diff`) may stand in one: gtmworks puts an invisible joiner after its "@", as in a cite. What the Engine kept is
read back from its session, by the two ways gtmworks sends a message.

| | Question | Answer |
| --- | --- | --- |
| C1 | A private Conversation: a board, a node and a Task, in Arabic and English? | Kept as written, every one read back, nothing opened. |
| C2 | A private Conversation: a file, a folder, the changes and a command named in a board's name and in a node's words? | The same. |
| C3 | A Team chat: as C1? | The same. |
| C4 | A Team chat: as C2? | The same. |

## Is a message that names no board answered from the board beside it?

**The lines are enough for the Agent's tools, for each of the three kinds.** Measured the same day on the same image by
`sh docs/engine-probes/carried-boards/app.sh` (about five minutes), which puts this checkout's app, worker, Plan board and database behind
the Engine and works the page as a person does. The model is stood in for: it takes the board's id from the message's own lines and
calls the tool a model would. So it says that the id, its form and the tools fit together, not how well a real model follows the line.

| | Question | Answer |
| --- | --- | --- |
| D1 | A whiteboard beside a private chat, "What is on it?" | `whiteboard_read` with that board's id; it reads its nodes. |
| D2 | "Add two ideas here" | Two nodes on that whiteboard, drawn on it beside the chat with no reload. |
| D3 | Two nodes of the same words, the second put into the message, "Name this one Paint" | The second is the one changed. |
| D4 | A Kanban board beside, "What is late?" | `kanban_list` with that board; it answers. |
| D5 | A Plan board the Agent was added to from the chip, "What is late?" | `plan_get_board` with that board's id; it reads its cards. |
| D6 | A shared whiteboard, the person's Role now Viewer | It is read; the change is refused (`whiteboardReadOnly`) with a reason the Agent can say, and nothing is on the board. |

A pin bump runs it with the other probes: the lines lean on the Engine keeping a message's words as they were given.
