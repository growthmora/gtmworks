file: `plugin-sales.test.mjs`
promise: #4199: a Company's leads, sales and revenue are totalled by its Odoo app's own grouping or not shown: more than 100 orders are counted and added whole with no row read, one amount a currency; days are cut at the Company's midnight; an order counts on the date of the very payment its rule asks for, and once; a rule that is no filter, names no date or that Odoo refuses is not kept and says why; a kept one says what it counts in the last 30 days; an answer that is cut, fails or has another shape is unread and never zero; and two Companies on one Engine never see each other's rule or figures.
runtime: 0.4 s
also guarded by: docs/engine-probes/app-read/odoo/run.sh (the same plugin over the real server and Odoo 19), numbers-sales.test.mjs (who may ask)
decision: new (#4199)
