file: `plan-board-content-section.spec.ts`
promise: The open Plan card shows its present channels, opens an older version whole, and is written there by keyboard and by touch (#5840)
promise: In the browser at 1440 and 390 px: only the present files show until an older version is picked; the keyboard alone writes, orders, submits and changes channels, and sees someone's newer words before it replaces them; a finger does the same, on a phone on targets of 44 px; a card with no channel has the outline kept in `tests/fixtures/plan-board-card-no-content.json`, which was written on `main` before the section.
runtime: 55 s
also guarded by: plan-board-content-channels.spec.ts (what the store keeps), plan-board-content-plain.spec.ts (a board with no reviewer)
decision: new (#5840)

## Cases
| `plan-board-content-section.spec.ts` "at 1440 px a card of three versions and two channels shows only its present files until an older version is opened whole, by the keyboard alone (#5840)" | stays | Which files the page draws, the viewer and where the keyboard goes are the browser's. |
| `plan-board-content-section.spec.ts` "at 390 px a card of three versions and two channels shows only its present files until an older version is opened whole, by the keyboard alone (#5840)" | stays | The same on a phone's layout. |
| `plan-board-content-section.spec.ts` "at 1440 px the keyboard alone writes a card's first channels, orders their files, submits them and writes one again; someone else's newer words are shown before they are replaced (#5840)" | stays | What is typed, kept through a reload and drawn beside a teammate's change is the page's. |
| `plan-board-content-section.spec.ts` "at 390 px the keyboard alone writes a card's first channels, orders their files, submits them and writes one again; someone else's newer words are shown before they are replaced (#5840)" | stays | The same on a phone's layout. |
| `plan-board-content-section.spec.ts` "at 1440 px a finger writes a channel, uploads, chooses and orders its pictures, submits it, opens an older version and removes a channel, on a phone each on a target of 44 px (#5840)" | stays | A finger's presses and the file picker are the browser's. |
| `plan-board-content-section.spec.ts` "at 390 px a finger writes a channel, uploads, chooses and orders its pictures, submits it, opens an older version and removes a channel, on a phone each on a target of 44 px (#5840)" | stays | The same on a phone, where each target's size is the browser's too. |
| `plan-board-content-section.spec.ts` "a card with no channel looks as it did, its files under Attachments and Submit for review below its description (#5840)" | stays | The outline is what the browser draws from the page's own code. |
