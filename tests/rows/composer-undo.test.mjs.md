file: `composer-undo.test.mjs`
promise: The box's own undo (#1468, A11): typing within 600 ms is one step and a pause or an edit that is not typing opens the next; a new edit drops the redo and a reset forgets all; the same text with other chips picked with "@" is a step of its own (#1501)
promise; Ctrl/Cmd+Z undoes, with Shift or Ctrl+Y redoes, and an Arabic keyboard is read by the key's place while a Latin layout keeps its own letter.
runtime: 0.1 s
also guarded by: components/message-box-input.test.tsx (the box's keys over typing, a paste and a picked entry)
decision: new
