file: `empty-company-roles.spec.ts`
promise: On a new Company's empty chat, board and Agent page, a Manager and a Viewer are told only what their Role can do (new, #4708).
runtime: 6 s
also guarded by: components/agent-empty-chat.test.tsx (the words of each state)
decision: keep
| `empty-company-roles.spec.ts` "${who.split('@')[0]} is told only what their Role can do on a new Company's empty chat and board" | stays | New (#4708): the Role the server reads decides the words of three pages. |
