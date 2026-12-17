file: `outside-assistant-cards.spec.ts`
promise: The Card tools of an Outside assistant over the fake Engine's Kanban board (#2138, ADR 0051, ADR 0050): a Contributor's real MCP client reads the board and a Card, makes a Card with its Agent (made on the Engine, dispatched, kept as theirs, its one Activity row naming the assistant)
promise, changes its title and description, comments under their name, stops it and lets it go on, and moves it, the Engine's own allow-list refusing a move it does not take; a Manager passes a Card in review and sends another back with their name on the pass and the reason, a Contributor may not review; a Viewer reads and every write is refused with its Role named and nothing reaches the Engine; an Agent not picked for the Member is absent and refused.
promise: Each Card tool takes the Company's board (the default when left out) and the Member may list the boards they see (#2510).
promise: Each act is one Activity log row with the person, the Card, its Agent and `via`, never a title or a comment.
promise: A move to Done on a named board completes the Task on its own board (#2642).
promise: A move to Done the Engine made but whose answer was lost is one move and one Activity row, and the same move sent again writes none (#2660).
runtime: 60 s
also guarded by: outside-assistant-mcp.spec.ts (the Conversation tools)
also guarded by, kanban-card-review.spec.ts and kanban-card-talk.spec.ts (the browser's own acts)
also guarded by, supabase/tests/outside_assistant.sql
decision: new (#2138)
decision, extended (#2510)
decision, extended (#2642)
decision, extended (#2660)

## Cases

| `outside-assistant-cards.spec.ts` "a Contributor reads the board, makes a Card with its Agent, and reads it: it is theirs, it starts, and one row names the assistant" | stays | The board's read and the Card's, the make on the Engine with its Agent and the dispatcher's tick, who made it, and the first Activity log row with `via` and no words. |
| `outside-assistant-cards.spec.ts` "a Card is changed, commented on under the Member's name, stopped, let go on and moved, each one a row" | stays | The Card's other acts through the browser's own modules: its fields, the comment's author, Stop and Continue on the Engine, an allowed and a refused move, and one row each with no Card words; a move to the column it is in, or a change to what the Task already says, is answered and writes no row, as nothing was done. |
| `outside-assistant-cards.spec.ts` "a Contributor passes a Card in review and a Manager sends another back, with their name on each" | stays | The review's two decisions with the person's name on the pass line and the reason, decided by a Contributor and a Manager as ADR 0050 item 6 lets any Member who may write (#3678), and the two rows naming each. |
| `outside-assistant-cards.spec.ts` "a Viewer reads but every write is refused with its reason, and an Agent not picked for the Member is absent and refused" | stays | The Role rule at the tool seam: a Viewer's eight writes name the Role and reach no Engine route, an Agent hidden from the Member has no Card and cannot be given one, and no refusal writes a row. |
| `outside-assistant-cards.spec.ts` "a make sent again with the same key is the same Card, not a second one" | stays | A client that retries a make after a lost answer, with the key it sent, gets the Task the Engine already made, as the browser's New task does (#1744). |
| `outside-assistant-cards.spec.ts` "a move to Done the Engine made but whose answer was lost is one move and one row, and sent again is no second row" | stays | A move whose answer is lost after the Engine made it is read back, so the tool answers it as made and logs it once; the retry finds it already in Done and logs nothing (#2660). |
| `outside-assistant-cards.spec.ts` "the Card tools take a board: the boards a Member may see are listed, a named board is read and made on, one not listed is missing, and a Viewer may not make there" | stays | Several boards (#2510, #2162): `list_boards` gives each board's id and name, `read_board`, `read_card`, `make_card`, `comment_card` and `move_card` act on the named board and on the default one when `board` is left out (a Task of another board is missing there and the refusal says to name its board), a board the Engine does not list or a slug it would not read is missing, and a Viewer is refused to make or move on another board as on the default one with nothing written to the Engine, and a move to Done completes the Task on its own board (#2642). |
