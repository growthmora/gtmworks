file: `kanban-lines.spec.ts`
promise: The board shows and filters by Business line over the fake Engine (#1158, spec #1050): each Card's tile names its line, Whole company, or an old name marked as not a line; the line filter offers every line (one no Card holds too)
promise, Whole company and each name that is not a line a visible Card carries, shows only the Cards of the value chosen, and a Card made while a line is chosen starts New card on that line (#1161)
promise, which offers no typed field, and carries its slug as its tenant; Card details name the line the same way; a line made in Settings is in the filter and in New card at once, and a Card made under it carries its slug; a Card made straight on the server carries a line's slug or no tenant, and a name that is not a line, or the old typed `project` field, is refused (#1161)
promise; in Arabic the filter, its values and a Card's line read «خط العمل», «كل خطوط العمل», «الشركة كلها» and «مش خط عمل», New card's line menu too, and the word Project is gone in both languages; a Company with no lines shows no filter and no line on the board, Card details or New card; a person who may change a Card changes its line in Card details from every line and Whole company, and the board, its filter, the Card's one counted comment and its Activity show it at once; a Card under a name that is not a line shows it marked and is moved under a line; a Viewer reads the line and the server refuses them; the same change in Arabic keeps the comment's fixed form (#1162).
runtime: —
also guarded by: `company-board.test.mjs` and `company-card.test.mjs` (the tenant read as a line, Whole Company or not a line)
decision: new (#1158)
decision, extended (#1162)

## Cases

| `kanban-lines.spec.ts` "the board offers every line, Whole company and a name that is not a line, and shows only the Cards of the value chosen" | stays | Added with #1158. The filter's values from the Engine's business-lines Skill and the Cards' tenants, each value's Cards on the board, and New card under the chosen line, which only the whole app over the wire fake shows. |
| `kanban-lines.spec.ts` "Task details name the Card's line, Whole company, or the name marked as not a line" | stays | Added with #1158. The Card's own read from the Engine, mapped on the server. |
| `kanban-lines.spec.ts` "a line made in Settings is in the board's filter at once" | stays | Added with #1158. A line made through the Settings section, then offered by the board's filter. |
| `kanban-lines.spec.ts` "in Arabic the filter, its values and a Card's line read in Egyptian Arabic, with no word for Project" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `kanban-lines.spec.ts` "a Company with no lines shows no line filter and no line on its Cards" | stays | Added with #1158. A Company whose business-lines Skill holds no line, its Cards' old tenants included; New card offers it no choice (#1161). |
| `kanban-lines.spec.ts` "a Card made straight on the server carries a line's slug or no tenant; a name that is not a line is refused" | stays | Added with #1161. The route's check against the lines the Engine's business-lines Skill holds now, which only the whole app over the wire fake shows. |
| `kanban-lines.spec.ts` "a person changes a Card's line in its details: the board and its filter show it at once, with one counted comment and an Activity line" | stays | Added with #1162. The Card window's line menu, the route, the plugin's route on the wire fake and the board drawing the answer, which only the whole app shows. |
| `kanban-lines.spec.ts` "a Card under a name that is not a line shows it, marked, and is moved under a line" | stays | Added with #1162. The not-a-line value in the menu, and the move through the plugin's route. |
| `kanban-lines.spec.ts` "a Viewer reads a Card's line and the server refuses them a change of it" | stays | Added with #1162. The read-only row and the route's Role check, with nothing changed on the Engine. |
| `kanban-lines.spec.ts` "a person moves a Card to Whole company, and the comment names no line in its fixed form" | stays | Added with #1162. The Arabic words of the menu and the comment's one English form. Since #3700 one English, dark test (ADR 0070). |
