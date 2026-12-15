file: `components/board-not-member.test.tsx`
promise: A board read answering 404 `boardNotFound` after a good one says the person is no longer a member of the Company, links to `/`, and draws no Task of the board it last read; any other failed read keeps the last read and says it could not refresh, in English and Arabic (#3403).
runtime: 2 s
also guarded by: board-live.test.tsx (the stream closed for a person no longer a Member reads the board once more)
decision: new (#3403)
