file: `components/approvals-count.test.tsx`
promise: The sidebar's approvals pill (#172): given a count still being read, it holds its place empty under the name Approvals and then shows the count; a count read before the page is drawn shows at once, and none waiting reads so.
promise: The Cards counted are those of every board of the Company that wait on the reader (#3338), one read for the pill.
promise: In a Company it adds the Engine board's Cards that wait on the reader once the board is read, empty until then, keeps them while the Engine does not answer, and counts the rows alone when there is no board to read (#841).
promise: A Company with no Engine has a known empty read and the pill counts the list's rows alone, while a read that never answered holds the pill's place with no count, never a zero (#3338).
runtime: 0.3 s
also guarded by: kanban-waiting.spec.ts (the whole app)
decision: new
decision, extended (#841)
