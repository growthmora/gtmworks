import { defineConfig } from 'vitest/config';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { playwright } from '@vitest/browser-playwright';
import { chromium } from 'playwright';
// Offline by default (#266): the runner refuses outside connections and names the host; the browser runs behind a proxy
// nothing answers (`nowhere`), and each outside address it tried is named.
import { nowhere, watchOutside } from './tests/offline.mjs';
import { readWhatsNew } from './lib/whats-new.mjs';
import { watchModules } from './scripts/vitest-modules.mjs';
import { recordStart } from './scripts/vitest-start.mjs';

// Outside requests each test browser session made (a session has its own context and runs its files one at a time), read
// and emptied by tests/components/offline-setup.ts after each test.
const outside = new WeakMap<object, string[]>();

// Only the `components` step of scripts/ci-fast.mjs names a file for the browser's start (#5898); knip and the editor load this config too.
if (process.env.COMPONENTS_START_LOG) recordStart(process.env.COMPONENTS_START_LOG, chromium);

// Screens tested as components in headless Chromium, as T3 Code does (#81).
export default defineConfig({
  // The React Compiler builds the screens as Next builds them (#2751), so a component test runs the memoised code a person gets.
  // tsconfig keeps JSX for Next to compile; here the React plugin compiles it with React's automatic runtime.
  // The tests' own helper components are not the app: a compiled `frame()` that returns the same element for the same
  // arguments would stop a test's rerender from reaching the screen under it, so only the app's files are compiled.
  plugins: [react(), babel({ parallel: true, presets: [reactCompilerPreset()], exclude: [/[\\/]node_modules[\\/]/, /\0rolldown\/runtime\.js/, /[\\/]tests[\\/]/] })],
  // Prebundled up front so Vite never reloads a running test to add it.
  optimizeDeps: { include: ['react/jsx-dev-runtime', 'react-dom/client', 'vitest-browser-react', 'mermaid', '@xyflow/react'] },
  // A client screen can load a server action (New's picked Agent, #769): Next replaces it with a reference, Vite follows
  // it to server code that imports `server-only`. Next's own empty stub lets the scan through, so it never gives up on
  // prebundling and reloads a running test.
  // Next 16's next/navigation loads a server module that reads this variable when it loads (dynamic-rendering-utils), where
  // Next's own browser build has already written it in; the test browser has no `process`, so it is written in here too.
  define: { 'process.env.NEXT_PRIVATE_DEBUG_RUNTIME_DATA': 'undefined' },
  resolve: { alias: { '@': import.meta.dirname, 'server-only': 'next/dist/compiled/server-only/empty.js' } },
  test: {
    include: ['tests/components/**/*.test.tsx'],
    setupFiles: ['tests/components/offline-setup.ts', 'tests/components/fresh-storage.ts', 'tests/components/fresh-pointer.ts'],
    browser: {
      enabled: true, headless: true, provider: playwright({ launchOptions: { proxy: nowhere } }), instances: [{ browser: 'chromium' }],
      commands: {
        watchOutside: ({ context }) => {
          if (outside.has(context)) return;
          const hosts: string[] = [];
          outside.set(context, hosts);
          watchOutside(context, host => hosts.push(host));
          watchModules(context);
        },
        // One round trip to the page first: Playwright delivers a page's events in order, so each request it had started
        // by then has been named.
        outsideRequests: async ({ context, page }) => { await page.evaluate(() => 0); return outside.get(context)?.splice(0) ?? []; },
        // The pointer just outside the window, which the test frame fills (#2713, tests/components/fresh-pointer.ts).
        parkPointer: async ({ page }) => { await page.mouse.move(-1, -1); },
        // The address of every frame in the page (#1489): an Agent's page that moved its own frame elsewhere shows there.
        frameUrls: ({ page }) => page.frames().map(frame => frame.url()),
        // A press inside an Agent's page (#4565), two sandboxed frames deep where the test's own page cannot reach: a real
        // pointer or key of the browser's, on the frame that holds `selector`.
        inAgentPage: async ({ page }, selector: string, act: { key?: string, hold?: number, hover?: true, tap?: number } = {}) => {
          for (const frame of page.frames()) {
            const found = frame.locator(selector).first();
            if (!await found.count().catch(() => 0)) continue;
            if (act.key && act.hold) { await found.focus(); for (let n = 0; n < act.hold; n++) { await page.keyboard.down(act.key); await page.waitForTimeout(600); } await page.keyboard.up(act.key); }
            else if (act.key) await found.press(act.key); else if (act.hover) await found.hover(); else await found.click({ clickCount: act.tap ?? 1 });
            return true;
          }
          return false;
        },
        // What's new as the server reads it from its files (#1231): the browser cannot read a folder.
        whatsNew: () => readWhatsNew(),
      },
    },
  },
});
