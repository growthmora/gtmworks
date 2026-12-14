// The page says its controls are wired (#3226): the server draws its root element `data-wired="false"`
// (addons/plan-board/pages.mjs) and the top bar's buttons at once, and each module wires its part as it runs. This is the
// page's last module, but a module before it that awaits (me.js loads saved-searches.js so) can still be wiring when it
// runs, so it waits for every other module of the page to finish first: importing a module the page already loaded
// answers once that module has run to its end, and loads nothing again. A press before then did nothing (#3091). The
// app's own pages say the same from their root layout (lib/wired.tsx); the browser tests wait for it before every act
// (tests/wired.ts). A module that failed is waited for no longer: its error is its own, not the page's wiring.
const others = [...document.querySelectorAll('script[type="module"][src]')].map(script => script.src).filter(src => src !== import.meta.url);
await Promise.allSettled(others.map(src => import(src)));
document.documentElement.dataset.wired = 'true';
