file: `components/numbers-sales.test.tsx`
promise: #4199: the top row of Numbers is spend, leads, sales and cost per sale, with the revenue and the cost per lead under it, each naming its app, its days, the period before it and when it was read; one app failing leaves the other's figures; the cost per sale shows only from both apps' readings in one currency and says why when it does not; the page says which rule is in use; and an Administrator sets it, reads why Odoo refused one and what a saved one counts in the last 30 days, on a phone and a desk.
runtime: 3 s
also guarded by: numbers-sales.test.mjs (the route), numbers.test.mjs (the cost), plugin-sales.test.mjs (the totals)
decision: new (#4199)
