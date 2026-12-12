file: `components/sidebar-live.test.tsx`
promise: The sidebar's one poll (#699): an Agent that fails while the page shows looks stuck on its tile within 5 seconds, its dot and its spoken name following with no page move; asleep and stuck have their own words in Arabic; a hidden tab asks nothing and asks again once it shows; one answer carries the Agents' states (the channels' counts and their kept list left with Channels, #922)
promise; an answer whose Agents differ from the ones drawn, shown to the reader or hidden from them meanwhile, draws the page again once, and the same Agents draw nothing again until the answer came back to the drawn ones or the page was drawn with other Agents, and a draw that did not show them is asked for again about a minute later, not every 5 seconds (#1433).
promise; a part of the page that streams in late (the Agent details panel) is put together in the browser with the state the server drew it with, then follows the store that moved meanwhile, with no hydration mismatch (#2856).
runtime: —
also guarded by: supabase/tests/agent_face_states.sql (what the read tells each reader)
also guarded by, agent-face-states.test.mjs (the reader)
decision: new
decision, extended (#2856): the late-hydration case is held here, at the store, where the race is; the disorderly Engine's replay of conversation-queue.spec.ts (seed 20261211-1) found it.
