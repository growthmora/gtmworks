file: `components/panel-edge.test.tsx`
promise: The side panel's edge drags the panel between 248 and 420 px, moves it by the arrow keys, Home and End, gives it its own width back on a double-click, keeps what was chosen in a cookie, and the panel gives way on a narrower window (#4436).
promise: A move that shows no other width in a narrow window leaves the width kept (#4436).
promise: The widths the edge keeps to are the design's tokens (#4436).
runtime: —
also guarded by: sidebar-room.spec.ts (the drag and the reload on the app)
decision: new (#4436)
