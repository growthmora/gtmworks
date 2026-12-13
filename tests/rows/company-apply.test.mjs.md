file: `company-apply.test.mjs`
promise: A Company-wide setting is applied, not stored (spec #935, #937, #938)
promise, against the fake Engine: an Administrator's Fallback model is written into every Agent profile and read back, each Agent's outcome answered (written, unchanged, refused, unreachable)
promise, one Activity log row for each Agent written and no other database write; a second apply writes only what differs, an Agent changed straight in the Engine is written over, and None empties every chain; a profile the Engine refuses or does not answer for is named while the others are still written, and applying again writes those; two Agents on one profile share one write and are each logged; a Manager, a malformed value, a model no Provider offers, an unknown setting, no Engine and an Agent list that cannot be read write nothing.
promise: The default model (#938) is written into every Agent's profile through its model route and never into the Company's shared space, one `model` row per Agent written; an Agent set alone to another model is written over by the next apply only; None, a malformed value, a model no Provider offers and a Manager are refused.
promise: The learning mode (#938) is both write approvals in every Agent's profile, never the shared space, a mixed profile written whole, one row per approval that changed; "follow", "mixed" and a non-mode are refused, and a profile whose write fails is named unreachable.
promise: An Undo writes back only to the Agents its apply wrote and only where each still holds what it wrote: an Agent changed since keeps its value and is answered `changed`, an Agent made since is never reached, nor a profile it shares with an Agent the apply wrote, and an Undo not of the shape writes nothing (#3204).
runtime: 0.4 s
also guarded by: provider-fallback.spec.ts
also guarded by, company-settings-apply.spec.ts (the applies on the app)
also guarded by; old-company-choices-off.test.mjs (nothing names the stored choices)
decision: new
decision, extended (#938)
