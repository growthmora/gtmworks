file: `conversation-admin-marks.test.mjs`
promise: #3903: the main Agent's Administrator mark follows each Turn's writer: an Administrator's Turn is marked as theirs and its main Agent tool act is kept naming the Administrator, then the next Turn by a non-Administrator owner has the mark cleared so the main Agent's team tools refuse it.
runtime: —
also guarded by: conversation-admin-acts-migration.mjs (the database clauses of an Administrator's Turn)
decision: new (#3903)
