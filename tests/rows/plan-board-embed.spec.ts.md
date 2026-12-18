file: `plan-board-embed.spec.ts`
promise: A Plan card's embed (#1789, spec #1365, follows #1379)
promise, through the real web server and the Add-on's own database: Share offers the card's embed code with a Copy button in English and in Arabic, the code being a frame of the card's read-only view — a page of the Add-on through the gate, at the card's own `c/<card>?embed` — at a fixed size, and the view shows the card's front and its Markdown description with a link that opens the card to a reader of its board, the missing page to a Company Member off a private board, the card to a visitor on a public board and the missing page to a visitor on a private board.
runtime: 25 s
also guarded by: frame-ancestors.test.mjs (the one address another site may frame, in both programs)
also guarded by, plan-board-addon.test.mjs (the embed page's own answer, its Markdown drawn as elements, and a mirror)
also guarded by, framing.spec.ts (another origin frames the embed and reads the card inside it)
decision: new (#1789)

## Cases
| `plan-board-embed.spec.ts` "Share offers the card's embed code with a Copy button (#1789)" | stays | The clipboard, the Share popover and the code's text are the browser's, and the card is the real database's through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-embed.spec.ts` "Share offers the card's embed code with a Copy button, in Arabic (#1789)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-embed.spec.ts` "Share offers the card's embed code with a Copy button (#1789)" keeps the proof. |
| `plan-board-embed.spec.ts` "the embed shows the card to someone who reads its board, and nothing of it to anyone else (#1789)" | stays | Who reads a board is the real database's roles through the gate, and a frame of another page is the browser's. |
