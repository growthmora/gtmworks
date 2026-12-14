// The page says its controls are wired (#3226): the server draws its root element `data-wired="false"`
// (addons/plan-board/pages.mjs) and the top bar's buttons at once, and each module wires its part as it runs. This is the
// page's last module, and modules run in the order the page lists them, so when it runs every one before it has run and
// every server-drawn control has its handler: a press before then did nothing (#3091). The app's own pages say the same
// from their root layout (lib/wired.tsx); the browser tests wait for it before every act (tests/wired.ts).
document.documentElement.dataset.wired = 'true';
