file: `components/turn-work.test.tsx`
promise: A Turn draws its thinking and its groups of calls in the order they happened, live and once the reply is in (#5523).
promise: The newest group stands open while the Agent works, the ones before it fold, and one the person opened, closed or opened a Step in stays as they left it, on the same elements (#5523).
promise: A Turn of 120 model calls is as tall as one of ten, its earlier stretches behind one line that opens to them, and one group of a hundred calls stands open on its newest five (#5523).
promise: What the person pressed stays in sight when a steer cuts the Turn, and showing the earlier Steps leaves the focus on the group (#5523).
runtime: 1.2 s
also guarded by: turn-order.test.mjs (the order read from the rows)
also guarded by; team-chat.spec.ts, conversation-socket.spec.ts (live, after a reload and stored, in a real page)
decision: new (#5523)
