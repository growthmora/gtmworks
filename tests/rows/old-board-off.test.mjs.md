file: `old-board-off.test.mjs`
promise: The old board is switched off (spec #831, #846): no product code (app, components, lib, the worker and the server) names one of the old Card tables, and the check itself finds one named in a line of code; the migrations of the spec drop no table and delete, empty, change or alter no row or table of the old board; the old Card tables are gone, dropped by one cutover that says so on its first line (#1296)
promise, and the database test that nothing names the old board lists every table and function that cutover drops.
runtime: 0.1 s
also guarded by: —
decision: new
