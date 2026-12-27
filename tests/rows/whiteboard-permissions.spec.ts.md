file: `whiteboard-permissions.spec.ts`
promise: An Administrator lets one Routine use a private whiteboard, in the browser with the real route and database (#5427, ADR 0100): what the page says first, the Run's changes on the open board and one press that takes them back, the giver told in the bell, a changed Routine refused and allowed again, a permission taken back over at the Run's next call, the Activity log's lines with no word of the board; and at phone width with long names in English and Arabic.
runtime: 30 s
also guarded by: components/whiteboard-permissions.test.tsx (each state of a row and the form), plugin-whiteboard-permissions.test.mjs (which Run is a Routine's), supabase/tests/whiteboard_permissions.sql (who may give one and what ends it)
decision: new (#5427)

## Cases

| `whiteboard-permissions.spec.ts` "one Routine is let use one private board: it works there while the board is open, the giver is told, and it ends when it is taken back" | stays | The page, the Agent's route, the database, another open page, the bell and the Activity log are one flow over the real server. |
| `whiteboard-permissions.spec.ts` "at phone width the form and the row hold long names in English and Arabic, and every control can be touched" | stays | Widths and heights as a browser lays the whole Agent page out. |
