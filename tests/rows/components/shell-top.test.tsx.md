file: `components/shell-top.test.tsx`
promise: The top bar (#3701) is drawn for every Company with its panel fold, Back, Forward and the search box; Lead's button only while the Company has a main Agent, and it opens the dock (a Viewer's opens it to read).
runtime: —
also guarded by: layout-walk.spec.ts and role-check.spec.ts (the bar in the whole app, by every Role)
decision: new (#3701)
