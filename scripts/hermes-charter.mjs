/** The Hermes charter every ticket carries (docs/agents/issue-tracker.md), with its Home line as the writer fills it. */
export const charterWith = home => [
  '## Hermes charter',
  '',
  'Every gtmworks ticket carries these lines, and they are part of its acceptance list.',
  '',
  `- [ ] **Home.** ${home}`,
  '- [ ] Nothing in the change is a second copy of something Hermes already has, and gtmworks stores nothing that Hermes keeps.',
  '- [ ] Hermes\'s own code and image are not changed: no patch, no fork. The Engine stays the pinned release as published.',
  '- [ ] Anything met on the way that Hermes lacks and that is not about people (who they are, their Role, what they may see, who wrote, who approved) is not built here: it is written on this issue for Omar.',
  '',
  'The pull request is opened only when every line of this ticket\'s acceptance list, these four included, is ticked in the pull request\'s body with where it was proved (a test, a file and line, a screenshot).',
].join('\n');
