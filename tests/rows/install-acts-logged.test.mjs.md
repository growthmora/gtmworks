file: `install-acts-logged.test.mjs`
promise: #5019: the install proof's reading of the Activity log for what the main Agent's tools carried out (`lib/install-acts-logged.mjs`) holds that each act has exactly one row, with its action, its setting or App and the person who asked, whichever reader wrote it: the real reader (`lib/agent-acts.mjs`) is run as the session's, as the worker's slow check, in both orders and at once. An act with no row, two rows, another person, another action or another App fails, naming the act.
runtime: 0.1 s
also guarded by: scripts/check-install-main-agent.mjs (on the pinned Engine, in the agents area)
decision: new
