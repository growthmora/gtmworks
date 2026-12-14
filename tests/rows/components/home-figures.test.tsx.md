file: `components/home-figures.test.tsx`
promise: On Home "Stopped cards" counts the stopped and failed Cards of the same board read as "Waiting on you" and opens the board, says it could not be read when the board is unreadable, and "Published this week" and "Bookings this week" say why they have no number instead of a bare "Unavailable"; at 390 in English and Arabic every label, number and reason is drawn and nothing spills sideways (spec #1554).
promise: "Waiting on you" is the rows and the Cards of every board that wait on the reader, one read for the sidebar and Home (#3338).
runtime: 1 s
also guarded by: unit.test.mjs (the count)
also guarded by, frame.spec.ts (Home's figures through the server)
decision: new
