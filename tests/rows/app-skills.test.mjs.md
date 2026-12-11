file: `app-skills.test.mjs`
promise: The Connect apps search's empty state reads the Skills each Agent the reader sees has switched on, from each profile in the Engine, as name and description only; a Skill switched off, an Agent the reader does not see and an essential Skill are never in it, and an Agent whose profile cannot be read has no list rather than an empty one (#2515).
promise: A search finds a Skill by its name or its description, folded as the App search folds Arabic and case, with a name's dashes read as spaces, once, with every Agent that has it.
runtime: 0.1 s
also guarded by: components/settings-apps.test.tsx (the empty state)
also guarded by: connect-apps-reach.spec.ts (the screen)
decision: new (#2515)
