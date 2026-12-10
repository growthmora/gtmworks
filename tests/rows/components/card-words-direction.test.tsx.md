file: `components/card-words-direction.test.tsx`
promise: In the English interface, a Card's own words are laid out in their main language by word count, never their first letter (#1042): a waiting question and a comment that start with an English word but are mostly Arabic read right to left with their English runs isolated, an English comment with an Arabic name reads left to right with the name isolated, each paragraph of a Markdown comment (#1038) takes its own direction, a link, a Latin word with an apostrophe, an id that starts with digits and a name with any hyphen inside an Arabic comment are each one isolated run, each drawn so with the window's stylesheets (the question's first English words at its right edge)
promise, a Card's summary and a run's note that hold an Agent's profile id read right to left, and so does such a description line, with its English runs isolated as one run across bold (Google Ads never reads reversed)
promise; an Arabic name with its vowel marks is one run, its last mark kept.
runtime: 1 s
also guarded by: kanban-card-talk.spec.ts (the question and comments on the real board)
decision: new
