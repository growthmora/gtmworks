file: `company-skill-page.test.mjs`
promise: One learned Skill's page in Learning (#181): its text is read from the Agent's own Engine profile with that Agent's name and its learning mode (#28)
promise; a Viewer, a person outside the Company and an Agent not listed for it have no page and ask the Engine nothing, a Skill the profile does not have is absent, a name that is not a Skill's never reaches the Engine, and an Engine that refuses leaves the page unread, never an empty Skill.
runtime: 0.1 s
also guarded by: skill-page.spec.ts (the page through the server)
also guarded by; hermes-skill-content.test.mjs (the driver)
decision: new
