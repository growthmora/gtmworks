file: `components/numbers-campaigns.test.tsx`
promise: #4200: the campaigns table says for each cell its figure or which app has none, is ordered by any column and opened to a campaign's ads by keyboard, shows no sale beside an ad, is read after the top row and again with it, asks the top row once for a total it no longer comes to, says which app could not be read and tries it again, shows ten rows until asked for all, and on a phone scrolls inside its own part with the names in sight and Arabic ones in their own direction.
runtime: 3 s
also guarded by: numbers-table.test.mjs (the join and the order), numbers-campaigns.test.mjs (the routes)
decision: new (#4200)
