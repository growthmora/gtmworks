file: `agent-events.test.mjs`
promise: The public door for an outside system's event (#4203, ADR 0078): a signed event reaches its own Agent's Engine byte for byte with one signature scheme's headers and nothing else, never another Company's; every refusal is one answer; a signature with no timestamp (but GitHub's) and an event with no id stop at the door; its size and its rate are limited before the Engine is asked; an Engine that did not take it is answered 503; a webhook that hands its events to a Routine is passed as any other, and the log says so; the same event starts one Run and one Activity log line; and no body, signature or secret is logged.
runtime: 0.4 s
also guarded by: scripts/check-install-agent-event.mjs (the pinned Engine, through the install's own gateway), agent-webhooks.spec.ts (the address the page shows takes an event)
decision: new (#4203)
