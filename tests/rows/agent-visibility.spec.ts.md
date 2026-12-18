file: `agent-visibility.spec.ts`
promise: The Owner turns a Member × Agent switch in Company settings; the Member's sidebar shows the allowed Agent and the main Agent only, and a hidden Agent's address is not found, by page and by the send API.
promise: (#15)
promise: An Agent hidden from them or shown to them while their page stays open leaves or joins their sidebar within the poll's 5 seconds, with no reload.
promise: (#1433)
promise: The board, the Company's Engine's own Kanban board, shows the Owner every Card and a Contributor, a Viewer and a Manager only the Cards of the Agents they see, on the page and in the board's answer.
promise: (#190, #834)
runtime: —
also guarded by: supabase/tests/member_agent_visibility.sql (every Role, the log, Conversations, the main Agent)
also guarded by; company-board.test.mjs (the board's read as the reader sees it)
decision: keep (#218, case by case above)

## Cases

| `agent-visibility.spec.ts` "the Owner shows an Agent to a Member, who then sees it while a hidden one stays absent, even by its address" | stays | Permissions (#15): the Owner's switch shows an Agent to a Member, whose sidebar then lists it, while a hidden Agent's address and the send route answer not found, and hiding it again takes it away; hiding one and showing another while the Member's page stays open changes their sidebar with no reload (#1433). |
| `agent-visibility.spec.ts` "the board shows a Member chips and Cards of the Agents they see only, and a Viewer filters by them too" | removed | #834 made the board the Engine's Kanban board: its Cards of hidden Agents are proven by the next case. The Agent chips that filter returned with #837 as the approved Assignee filter, `kanban-card-edit.spec.ts` "the board's Assignee filter offers a Member the Agents they see only, and a Viewer filters by them too"; a Card's crew line was the old board's and has no Engine equivalent (ADR 0033); the Manager's waiting count returned with #841 in kanban-waiting.spec.ts, where a review of an Agent hidden from the Manager is in the Owner's list and bell and not the Manager's. |
| `agent-visibility.spec.ts` "the board shows a Member the Cards of the Agents they see only, a Viewer too" | stays | Permissions (#190 on the Engine's board, #834): each Agent on its own Engine profile with one Card on the fake Engine; the Owner sees all three, the Contributor, the Viewer and the Manager only the Cards of the Agents they see, and the board's answer holds no hidden Card or name. |
| `agent-visibility.spec.ts` "a switch's thumb springs to the end side and fades its colour, and jumps with reduced motion" | stays | New in #129: the Owner's real switch in Company settings, turned on and off through the server, its thumb's motion and its place at the end side in each language the account is saved in, and with reduced motion. The rule alone is `components/motion.test.tsx`. Changed (#3700): left to right only (ADR 0070). |
| `agent-visibility.spec.ts` "a switch whose save cannot be sent turns back and says so, and the page stays" | stays | New in #1406: the browser goes offline as the Owner turns a switch, so the server action throws; the switch turns back and says "Not saved: no connection. Try again." on its own line, the Members table stays instead of the app's error page, the database keeps the earlier value, and back online the same switch saves. The switch's catch alone is `components/team-table.test.tsx`. |
