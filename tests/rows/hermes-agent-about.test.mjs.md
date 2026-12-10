file: `hermes-agent-about.test.mjs`
promise: An Agent's name, About and title are read from the Engine's profile list, and About is written on the profile's description route: the trimmed answer is what comes back, and a refusal, an unknown profile, an unreachable Engine or a description that is not text is a state, never a throw.
promise: (#161)
runtime: 0.2 s
also guarded by: agent-about.test.mjs (the service)
also guarded by; agent-settings.spec.ts (the page)
decision: new
