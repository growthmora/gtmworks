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
| **B4. A sub-agent** | `delegate_task` leaves its sub-agent working in the background, whose first step comes after the Turn that sent it has ended. It answers nobody by then, so a private board is closed to it; the Agent itself reads the board and hands over what is needed |
| **B5. A Run no person's message started** | It read a shared board, found a private one closed, and the board it made is shared with the Company |
| **B6. Archive** | The Agent archived a board and could change it no more. It is still there for the person, who restores it or deletes it for good |

## What the Engine does that the tools are written for

- **It checks a call against the tool's schema first, and refuses the whole of it for one word outside an `enum`.** So `do` and
  `kind` are plain text in `whiteboard_change`'s schema: gtmworks refuses the one act, says why, and does the rest.
- **The plugin's tools are deferred** (`plugin-tool.md`, section 3): the model finds them by search and calls them through
  `tool_call`, so their descriptions, 3,900 characters together (#5207), are in no request that does not ask for them.
- **A reply reaches the page before its Turn is in the session.** The probe waits for the session's own last row.
