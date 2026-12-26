file: `components/copied-words.test.tsx`
promise: Words selected on a page and copied go out as what they are (#5307): a reply's headings, lists, table, links and bold with no style, icon or a block's own Copy; a part of a list and a row with the list and the table they stand in; a Task's description, drawn a row for each item, as one list in another with what is done; line breaks kept, and what is out of sight or for a screen reader alone left out.
promise, a copy a field or a part of the page answers is left to it. Copy puts HTML beside the text, over plain HTTP too, and the text alone where a browser keeps no HTML.
runtime: 1 s
also guarded by: conversation-read.spec.ts (Ctrl+C on a reply in the whole app)
also guarded by, plan-board-card-beside.spec.ts (Ctrl+C on a Plan card's description)
decision: new (#5307)
