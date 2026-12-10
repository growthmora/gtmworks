file: `card-line.test.mjs`
promise: #1156 (spec #1050): a Card's Business line changed through gtmworks's plugin route.
promise: Over the Hermes wire fake through the board's handle: the Card's tenant set to a slug and to none (Whole Company)
promise, each change leaving exactly one comment `Line changed: <old> -> <new>, by <person>` under `gtmworks`, the same line again changing nothing and leaving none, counted with a plain search; refused with no key or a wrong key, an unknown Card answered `Card <id> not found`, an archived Card and a line that is no slug refused with no comment.
promise: Over the plugin's own Python with a stand-in Kanban store: the tenant and the comment are one step (a comment that cannot be written leaves the line)
promise, a name from before lines is named as it was, and the form is the one the fake answers with.
runtime: 0.2 s
also guarded by: docs/engine-probes/plugin-tool/probe.mjs (the same on the pinned Engine, section 11 of its record)
decision: new
