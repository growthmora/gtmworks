file: `components/settings-words-kept.test.tsx`
promise: What is typed in a new Routine (in Settings and on an Agent's page), a Routine's text, an Agent's memory note, a Skill's text, your note, your bio and the company's description is there again when its box is drawn again, for that person alone, until it is saved, added or cancelled
promise; a Routine's text is saved over the text it was started from, so one changed meanwhile is refused, and your note, your bio and the company's description say that what is in them is not saved and never bring words back over a text changed since (#5222).
runtime: 3 s
also guarded by: card-drafts.test.tsx (the same store under a Task's boxes)
decision: new (#5222)
