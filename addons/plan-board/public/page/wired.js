// The page says its controls are wired (#3226): the server draws its root element `data-wired="false"`
// (addons/plan-board/pages.mjs) and the top bar's buttons at once, and each module wires its part as it runs. This is the
// page's last module: the page's one script (addons/plan-board/assets.mjs, #3452) imports every module of the page in
// order and this one after them, and runs each to its end before the next, one that awaits (me.js loads
// saved-searches.js so) included. A press before then did nothing (#3091). The app's own pages say the same from their
// root layout (lib/wired.tsx); the browser tests wait for it before every act (tests/wired.ts).
document.documentElement.dataset.wired = 'true';
