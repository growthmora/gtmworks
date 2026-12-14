file: `components/card-window.test.tsx`
promise: A comment in the Card window is read as Markdown by the description's reader (#1038): an Agent's ``**bold** and `code` `` shows bold and code with no stars or backticks left; a to-do line in a comment is a mark nobody can tick there; each block keeps its own direction, an Arabic line beside an English one, in either interface; nothing is drawn as HTML and no picture is loaded; a short plain comment is still one bubble with its words; when the window's own Engine read fails, those fields are marked unread and no priority or model control is offered (#2158).
promise: A Card opened from a place that reads every board is read and commented on its own board, never the one this browser chose (#3338).
runtime: 1 s
also guarded by: kanban-card.spec.ts (comments on the whole app over the fake Engine)
decision: new
