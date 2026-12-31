file: `plan-board-content-platforms.spec.ts`
promise: A channel of a card's content shows its platform's logo, and Review content says when the card is due (#5837)
promise: Through gtmworks's gate on the real database: a platform is kept with its channel and read back by people and Agents, one not on the list is refused naming the list, and a submission without one is as before.
promise: In the browser at 1440 and 390 px: each platform's own logo beside the channel's name on the card, its form, its front, in Focus, in the Calendar and in Review content, heard once and never loaded from a platform; the due date in two time zones, or that there is none; ten channels with long names in two languages read whole on a phone.
runtime: 1 min
also guarded by: plan-board-content-parts.test.mjs (each platform's file and name)
decision: new (#5837)

## Cases
| `plan-board-content-platforms.spec.ts` "a platform is kept with its channel and read back by people and by Agents, one that is not on the list is refused naming the list, and a submission without one is as before (#5837)" | stays | The gate, the Agent's tool and the Add-on read one submission from the real database. |
| `plan-board-content-platforms.spec.ts` "at 1440 px each platform shows its own logo beside the channel's name, on the card, its form, its front, in Focus, in the Calendar and in Review content, and is heard once (#5837)" | stays | That a logo loaded, and what a screen reader hears of it, are the browser's. |
| `plan-board-content-platforms.spec.ts` "at 390 px each platform shows its own logo beside the channel's name, on the card, its form, its front, in Focus, in the Calendar and in Review content, and is heard once (#5837)" | stays | The same on a phone's layout. |
| `plan-board-content-platforms.spec.ts` "Review content says when the card is due in the reader's own time zone, or that it has no date, and ten channels with long names in two languages are read whole on a phone (#5837)" | stays | The reader's time zone and whether a long name is cut are the browser's. |
