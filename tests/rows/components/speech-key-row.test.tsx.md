file: `components/speech-key-row.test.tsx`
promise: On a phone, a speech-to-text provider with a key keeps its name and its state on a line each, its "Remove key" and "Replace key" under them inside the card.
runtime: 2 s
also guarded by: settings-models.test.tsx (what the row's controls do)
decision: new (screen walk)
