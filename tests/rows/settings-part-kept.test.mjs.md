file: `settings-part-kept.test.mjs`
promise: The web process's last good read of a Settings part (#2477, ADR 0030 point 4): kept per Company, reader, Role and the Agents the reader sees, and for nobody else; not kept from a read that was not good or whose Engine is unknown; dropped by a write to the Company's Engine's management listener, with a read that began before the write ended never kept after it, while reads, the apps' tests and the Run API's calls drop nothing; a measured read counts its profiles and is not good when an Engine call did not answer; the memory is bounded; and the `settings_part_read` line names the part, its time, the profiles read and its source and nothing else.
promise, the Company's apps list is kept as a part of its own, per language, and in no section a page is drawn with, and its `settings_part_read` line says `apps` (#2498).
promise, an Engine read's `settings_part_read` line says what it spent on the Engine's answers (`engineMs`, `asked`, `joined`, `landed`), whole numbers only, and every part the route reads has its section in the one table (#3216).
promise, and its own `calls` of the Engine, the batches a write `dropped`, and the `slowest` call by its bare route with `slowestMs`; a route that is not a bare path is not written (#3266).
promise, a message, a Task, a file or a spoken reply drops nothing kept, while a write of anything Settings shows, or of a route no list names, drops it all (#4248).
runtime: 0.1 s
also guarded by: settings-part-kept.spec.ts (the memory in the running app)
also guarded by; company-apps.test.mjs (a Company Apps list with one profile's read failed is not good, partFailed, #3042)
decision: new
decision, extended (#2498)
decision, extended (#2498): a list naming an Agent the view does not hold is not kept
decision, extended (#3216)
decision, extended (#3266)
decision, extended (#4248)
