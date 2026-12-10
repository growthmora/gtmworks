file: `plan-board-search.test.mjs`
promise: A search as typed, read into terms (#1390, spec #1365 story 76): words and quoted phrases, `@` members, `#` labels, `board:`, `list:`, `name:`, `description:`, `checklist:`, `comment:`, `has:`, `due:`, `created:`, `edited:`, `is:` and `sort:` with their values, `-` before any term; the sort edited by default; what is not understood kept to tell; a search too long, or of more than twenty terms, refused.
runtime: 0.1 s
also guarded by: plan-board-filter.spec.ts (each operator on the real database through the gate)
decision: new (#1390)
