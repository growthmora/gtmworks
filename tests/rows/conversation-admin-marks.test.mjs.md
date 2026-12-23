file: `conversation-admin-marks.test.mjs`
promise: #3903: the main Agent's Administrator mark follows each Turn's writer: an Administrator's Turn is marked as theirs and its main Agent tool act is kept naming the Administrator, then the next Turn by a non-Administrator owner has the mark cleared so the main Agent's team tools refuse it.
promise: A message to an Agent on its own model asks the Engine for nothing the Providers offer; an Administrator's to the main Agent asks for it in one call, with no model list while no key and subscription share a provider (#4379).
runtime: —
also guarded by: conversation-admin-acts-migration.mjs (the database clauses of an Administrator's Turn)
decision: new (#3903)
decision, extended (#4379)
