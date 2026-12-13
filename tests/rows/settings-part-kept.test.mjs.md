file: `settings-part-kept.test.mjs`
promise: The web process's last good read of a Settings part (#2477, ADR 0030 point 4): kept per Company, reader, Role and the Agents the reader sees, and for nobody else; not kept from a read that was not good or whose Engine is unknown; dropped by a write to the Company's Engine's management listener, with a read that began before the write ended never kept after it, while reads, the apps' tests and the Run API's calls drop nothing; a measured read counts its profiles and is not good when an Engine call did not answer; the memory is bounded; and the `settings_part_read` line names the part, its time, the profiles read and its source and nothing else.
promise, the Company's apps list is kept as a part of its own, per language, and in no section a page is drawn with, and its `settings_part_read` line says `apps` (#2498).
runtime: 0.1 s
also guarded by: settings-part-kept.spec.ts (the memory in the running app)
decision: new
decision, extended (#2498)
decision, extended (#2498): a list naming an Agent the view does not hold is not kept
decision, extended (#3042): a read with a part that failed (partFailed) is not kept; company-apps.test.mjs reads one profile failing
