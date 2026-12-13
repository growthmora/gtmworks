file: `skills-page.test.mjs`
promise: The Skills page's model (#2039): a Skill's plain name is its own SKILL.md's title, else its first heading, else its name in words, one short line, never its raw name; each Skill falls in Company knowledge, Installed by the team, Learned by the agent itself or Built into gtmworks by what the Engine says of it; every Skill is held once with its state on each Agent that holds it, and who has it on counts only Agents whose Skills were read; with no search the four groups show with their counts, Company knowledge and the team's open, and one Agent picked counts its own Skills on; a search matches the plain name, the description, the group and the raw name (marked for "Also called"), in any case and Arabic, opens every group with a hit, hides the rest, and searches only the picked Agent's Skills.
runtime: 0.1 s
also guarded by: components/skills-list.test.tsx (the page drawn), skills.spec.ts (the page on the local stack)
decision: new (#2039)
