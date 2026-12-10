file: `components/message-box-emoji-load.test.tsx`
promise: Shortcodes typed while the emoji table is still loading (#1468, A17)
promise, with the table held back until the test lets it go: two typed before it arrives both turn, with what was typed after them kept and the caret at the end, and one undo gives both back; one completed twice (its colon taken back and typed again) turns once with the text after it whole; one still waiting when its message is sent stays as typed, and Try again sends that same text with the same send key; one that turns after the person has moved to another field leaves the focus and their typing in that field; one that turns while the caret is before it leaves the caret there, and one that turns while a word before it is selected keeps it selected; a refused message brought back by a shortcode that turns after a file was added goes with a key of its own.
runtime: 1 s
also guarded by: components/message-box-input.test.tsx (shortcodes once the table is there)
also guarded by; emoji-shortcodes.test.mjs (the rule and the table)
decision: new
