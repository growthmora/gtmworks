file: `agent-details-working-now.spec.ts`
promise: An Agent's details beside or over a Conversation say "Working now" in Activity only while the Agent works, following the same live state as their head: when the Run ends and the head turns Idle, the row leaves with no reload, beside the chat at 1440 and over it at 390 (#1606).
runtime: —
also guarded by: components/agent-activity.test.tsx (the row against the sidebar's poll alone)
decision: new (#1606)

## Cases

| `agent-details-working-now.spec.ts` "beside a Conversation, "Working now" shows with the working dot while the Run is open and leaves when the head turns Idle, with no reload" | stays | New (#1606): a real Turn on the fake Engine held open, the head and the row both Working with the working dot, then the Turn's end, the head Idle and no row, with no page load. |
| `agent-details-working-now.spec.ts` "at 390 wide, details opened during a Run and left open show no "Working now" once the Run ended" | stays | New (#1606): the details opened over the chat during the Turn show the row; left open while the Turn ends, they show Idle and no row. |
