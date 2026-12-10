file: `skill-page.spec.ts`
promise: A learned Skill's page inside Settings › Learning (#181): the Agent page's row and the Learning list both open it, Back returns to Learning with that row's link focused, the page shows the description under the Skill's name and the Engine's text as plain steps in one column with whose Skill it is and no Before, After, version, Why or restore (#2037)
promise, a Contributor and a Manager read it, and a Viewer has no Learning section, no link and no page at its address; the Activity log row an Agent's own save wrote opens that Skill's page too (#2066).
runtime: —
also guarded by: company-skill-page.test.mjs (the read and the role check)
also guarded by; components/skill-page.test.tsx (the page)
also guarded by; components/activity-log.test.tsx (the log row's link and Roles)
also guarded by; hermes-skill-content.test.mjs (the driver)
decision: new (#181)
decision; extended (#2037)
decision, extended (#2066)

## Cases

| `skill-page.spec.ts` "the Agent page's learned Skill opens its page, and Back returns to Learning with that row focused" | stays | A journey through the server (#181): only the whole app shows the Agent page's link opening the Learning sub-route, the description and the Engine's text as plain steps in one column under Steps with the Skill's owner and no learning mode (#1483, #2037), the focus on Back when it opens, and Back landing on the learned row's link. `components/skill-page.test.tsx` draws the same page and the Back link's focus address; `company-skill-page.test.mjs` reads it and checks the Role on the server. |
| `skill-page.spec.ts` "the Learning list's learned Skill opens the same page, which a Contributor reads with no restore" | stays | A Contributor's read through the server (#181): the Learning list's own link opens the page, its text and Steps are drawn, and no restore control is offered, because the pinned Engine has no management route over the Skill ledger. |
| `skill-page.spec.ts` "a Manager reads the Skill page too, and no restore is drawn for them either" | stays | The Manager's read (#181): the Agent page's link opens the page and the Manager is drawn no restore, as the Owner and the Contributor are none: the Engine route they would need does not exist. |
| `skill-page.spec.ts` "a Viewer has no Learning section, no link, and cannot open the page's address" | stays | Permissions (#181): a Viewer's page has no Learning section and no "See the steps", and the Skill's address is refused on the server (`readCompanySkillPage` reads the Role from the database), drawing their own section instead. `company-skill-page.test.mjs` checks the refusal for a Viewer and a person outside the Company without asking the Engine. |
| `skill-page.spec.ts` "an improved Skill row in the Activity log opens that Skill's page" | stays | A journey through the server (#2066): the row an Agent's own save wrote in the Activity log opens the Skill's page by the address the Agent page and the Learning list use, with the Skill's name heading it and the line saying whose Skill it is. `components/activity-log.test.tsx` draws that link for the Roles that read Learning; `activity-log.test.mjs` marks which Skill of which Agent the row names. |
