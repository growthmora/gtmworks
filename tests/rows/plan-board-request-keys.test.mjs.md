file: `plan-board-request-keys.test.mjs`
promise: The Plan board's one request-key helper (#3492)
promise, without its database: a key claimed twice is fresh once and the second claim reads the first one's row and what its write kept; two people's same key are two keys and an Agent's is held under the Agent; a day-old key is fresh again; the hourly sweep and a Company's erasure reach every key table; each key table is its migration's, keyed by Company, owner and key with its time, and a person's go with their own rows.
runtime: 0.1 s
also guarded by: plan-board-copy-requests.test.mjs, plan-board-comment-retry.spec.ts, plan-board-member-agents.spec.ts
decision: new (#3492)
