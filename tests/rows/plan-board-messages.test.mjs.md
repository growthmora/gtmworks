file: `plan-board-messages.test.mjs`
promise: The Plan board's words are a catalogue per area, `addons/plan-board/messages/<area>.<language>.json` (#1821): read together, they say each word once and in English and Egyptian Arabic both, none empty.
promise: Proved red on a word in two areas, a word twice in one file, a word in one language alone, an area with one language's file alone, a file not named `<area>.<language>.json`, and a missing word whose key every object has, as `toString`; a word keyed `constructor` is read as any other.
runtime: 0.1 s
also guarded by: addons/plan-board/messages.mjs
decision: new (#1821)
