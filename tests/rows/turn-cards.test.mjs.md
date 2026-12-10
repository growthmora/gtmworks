file: `turn-cards.test.mjs`
promise: The cards a Turn leaves, read from the Engine's session rows as the probe recorded them (lib/turn-cards.mjs, #1488): a delegate_task answer is one card per sub-agent, working until the Engine's async_delegation_complete row of that delegation says done, failed or, when it does not say which, ended, with its seconds, and on a page older than the session's newest, where that row may be past what was read, ended with none and marked unread; a refused call, a sub-agent id that is not one or a row that is not JSON is no card; the files a Turn changed are each named once with lines added and removed summed and new when the first change made it, from write_file, patch and edit_file diffs the Engine kept (a line inside a hunk that starts "+++ " or "--- " counted as the file's own)
promise, a failed tool and any other tool aside; a file tool row with no diff kept is none; a message archived with no words is a compacted one, one that kept its words, a live one or a call is not.
runtime: 0.1 s
also guarded by: conversation-turn-cards.spec.ts (the same cards on a person's page)
decision: new (#1488)
