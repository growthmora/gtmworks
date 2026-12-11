file: `skill-text.test.mjs`
promise: A Skill's text as a person reads it (#2037): the front matter's lines are dropped and its description is read apart, a quoted one without its quotes and a block scalar's indented text rather than its YAML indicator, text with no front matter, an opening `---` with no closing one and a `---` divider later in the body are no header, a browser's CRLF adds no line, heading, list and emphasis marks go while an Arabic line keeps its characters, a link keeps its label, and a literal asterisk outside emphasis or in a code span stays; the same line is untagged, a line only in one text is New or Removed, and a line whose wording changed while keeping its first two words is Edited in both texts, never guessed across different openings, so two versions with different front matter tag only their body lines.
runtime: 0.1 s
also guarded by: skill-page.spec.ts (the one column the page draws, because the pinned Engine reads no earlier text)
also guarded by, components/skill-page.test.tsx (the description and steps on the page)
decision: new (#181)
decision; extended (#2037)
