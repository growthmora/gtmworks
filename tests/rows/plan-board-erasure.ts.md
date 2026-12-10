file: `plan-board-erasure.ts`
promise: browser helper: a Plan board erasure held pending in its own psql session, so the Add-on's eraser (`addons/plan-board/store/erase.mjs`, `for update skip locked`) passes it by while the store still reads it as pending; the wait times out; `release` lets the eraser take it, and `dispose` ends the session, makes a request never released done so the eraser never takes it, and leaves no row behind (#1882, for the cases of #1807, #1801 and #1738)
runtime: —
also guarded by: —
decision: helper
decision, new (#1882)
