# A whole day on a phone, in Arabic

First version, 24 December 2026. The work goes on, and this page is kept current.

The day is done on the local app with its demo team, in a real browser as a phone: touch and no mouse, 390x844 first. Names, messages and cards are in Arabic, with English words, numbers and links in the same line. Words are written the way a phone's keyboard writes them, one word growing in the field, not key by key.

## Faults, the costliest first

| What a person met | Kind | Now |
|---|---|---|
| **On Android, searching a Plan board card's Members or Labels wrote every word wrong**: `ليلى` became `لليليلليلىليلى`, and nobody was found. The archive's, the board labels', Power-Ups' and the emoji search did the same, in any language. | A task that can't be finished | Fixed, on its way to `main` |
| **A number written against a Latin word was drawn as another number** in an Arabic line: `3.2x` as `2x.3`, `1,200kg` as `200kg,1`. A phone number's groups came last to first, and a link with an Arabic path was cut in two and reordered. | Arabic says something else | Fixed, #4865 |
| **Arabic that was there was not found**: `الحملة` for `حملة رمضان`, `٢٠٢٦` for `2026`, `عبد الله` for `عبدالله`, two words in the other order, a colleague's name without its hamza when inviting them to a board. | Arabic says something else | Fixed, #4877 |
| **An iPhone zooms the page in on every message**, search and form, as every field's letters are under 16 px, and leaves it wider than the screen. | Many more touches | Repaired in the code, on its way. Known from how Safari behaves: it can't be seen here |
| **An Android keyboard lies over a page's foot**, so a dialog's Save is under it. | A control under the keyboard | Repaired in the code, on its way |

## The day, task by task

Being walked now. This table comes with the touches of each task, before and after.
