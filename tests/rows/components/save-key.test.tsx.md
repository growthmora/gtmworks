file: `components/save-key.test.tsx`
promise: Ctrl+Enter, or ⌘+Enter, saves what is written, once for each press, in every field of several lines that has a Save: an Agent's memory note, its role and its instructions, a webhook, a Routine, your note, your bio, the company's description and its knowledge, a Skill, the Numbers rule, a Task's completion summary (its window, its menu, the selection bar), the reason a result is sent back, a part of a question and a Plan card made from a whiteboard; Enter alone starts a new line there, and a word still being composed is never saved by it. Pressed again while a save is on its way, it sends nothing (#5271).
runtime: 4 s
also guarded by: settings-words-kept.test.tsx (the same boxes, saved by their button)
decision: new (#5271)
