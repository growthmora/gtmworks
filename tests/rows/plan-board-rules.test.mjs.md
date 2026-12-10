file: `plan-board-rules.test.mjs`
promise: A Plan board's automation rules (#1392)
promise, the Add-on's side without its database: a trigger (a card added, made or moved into a list by anyone or by the rule's maker, a day and time once, daily, on certain days or monthly in a zone, a due date minutes, hours, days, weeks or months away) and one to ten actions (a move or copy to another board, each thing a remove takes off, a date set an amount of a unit on, a sort by a field up or down, the due date marked either way, leave) keep only their own fields, each checked, and anything else is refused with its word; a card rule hears a card made in or moved into its list, by anyone or by its maker alone, and never a move within it, the entry on the board a card left, or a rule's own change; a calendar rule's next run is at its time on its zone's clock, a month without its day on its last day, and a date gone by runs no more.
runtime: 0.1 s
also guarded by: plan-board-automation.spec.ts (through the gate, with the store and the Add-on's clock)
decision: new (#1392)
