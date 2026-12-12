# The one search box reaching inside Tasks and Plan cards

gtmworks's one search box (Cmd-K) finds things by their names (#1476), and the words said in Conversations under "In messages". It does not search the text inside a Task or a Plan card.

## Why this is out of scope

Hermes Desktop's command palette matches names only (`apps/desktop/src/app/command-palette/index.tsx`), and Hermes Desktop is the yardstick for what gtmworks offers (Omar's decision 0108: its power, not its look). Each board already has a search of its own that reads inside its cards:

- The Kanban board has its own search. Today it reads a Task's id, title and description (`app/board-filters.tsx`, `matchesSearch`); #2941 brings it to the seven fields Hermes's own Kanban page reads (ADR 0050), adding the result, the latest summary, the assignee and the line. The result is where an Agent's hand-off text lives, so once #2941 is built a word from a finished draft is found there.
- The Plan board searches names, descriptions, checklists and comments on every one of its pages, with operators (#1390).

A copy of those searches inside the one box would be a search Hermes does not have, and two places that must answer the same way. The need behind the request, finding the draft an Agent wrote, is met by the Kanban board's search once #2941 is built, and by the Library page of what the Agents made (#2786, designed first).

## Prior requests

- #2787: "the search box finds a draft by a word inside a Task or a Plan card, not only Conversations" (no, Omar, 2026-12-12)
