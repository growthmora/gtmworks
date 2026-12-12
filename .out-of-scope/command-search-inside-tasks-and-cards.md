# The one search box reaching inside Tasks and Plan cards

gtmworks's one search box (Cmd-K) finds Agents, Conversations, Members, views and settings by their names, and the words said in Conversations under "In messages". It does not search the text inside a Task or a Plan card.

## Why this is out of scope

Hermes Desktop's command palette matches names only (`apps/desktop/src/app/command-palette/index.tsx`), and Hermes Desktop is the yardstick for what gtmworks offers (Omar's decision 0108: its power, not its look). Each board already has a search of its own that reads inside its cards:

- The Kanban board's search reads a Task's id, title, body, result, latest summary, assignee and line, as Hermes's own Kanban page does (#2941 brings the last four, ADR 0050). The result is where an Agent's hand-off text lives, so a word from a finished draft is found there.
- The Plan board searches names, descriptions, checklists and comments on every one of its pages, with operators (#1390).

A copy of those searches inside the one box would be a search Hermes does not have, and two places that must answer the same way. The need behind the request, finding the draft an Agent wrote, is met by the Kanban board's search and by the Library page of what the Agents made (#2786).

## Prior requests

- #2787: "the search box finds a draft by a word inside a Task or a Plan card, not only Conversations" (no, Omar, 2026-12-12)
