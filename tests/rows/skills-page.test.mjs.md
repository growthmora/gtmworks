file: `skills-page.test.mjs`
promise: The Skills page's model: a Skill's plain name is its own SKILL.md's title, else its first heading, else its name in words, one short line, never its raw name (#2039).
promise: A title quoted, with its quote doubled or escaped, or written as a folded or literal block, is read as YAML reads it (#2039).
promise: Each Skill falls in Company knowledge, Installed by the team, Learned by the agent itself or Built into gtmworks by what the Engine says of it (#2039).
promise: Every Skill is held once with its state on each Agent that holds it, and who has it on counts only Agents whose Skills were read (#2039).
promise: Two Agents whose own SKILL.md of one name say other words each show and are found by their own (#2039).
promise: With no search the four groups show with their counts, Company knowledge and the team's open, and one Agent picked counts its own Skills on (#2039).
promise: A search matches the plain name, the description, the group and the raw name (marked for "Also called"), in any case and Arabic, opens every group with a hit, hides the rest, and searches only the picked Agent's Skills (#2039).
runtime: 0.1 s
also guarded by: components/skills-list.test.tsx (the page drawn)
also guarded by, skills.spec.ts (the page on the local stack)
decision: new (#2039)
