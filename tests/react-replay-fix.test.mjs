// The React Next 15 bundles takes up an element again from inside it when a part under it, still streaming in, lands
// during hydration, and reports the page's own HTML as a mismatch (React #418; the Activity log, #2813). The build gives
// that React the fix React itself shipped (react-dom 19.3: an element replayed while hydrating starts from its own place
// again), through scripts/react-replay-fix-loader.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fixReplay from '../scripts/react-replay-fix-loader.mjs';

const run = (source, path = 'node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js') => fixReplay.call({ resourcePath: path }, source);

// Every browser build of React that Next bundles: the client and the profiling build, stable and experimental.
const builds = ['react-dom', 'react-dom-experimental'].flatMap(dir => ['react-dom-client.production.js', 'react-dom-client.development.js', 'react-dom-profiling.development.js']
 .map(file => `node_modules/next/dist/compiled/${dir}/cjs/${file}`));

// React's own fixed text (react-dom 19.3.1, replaySuspendedUnitOfWork), for the production build.
const upstream = `    case 5:
      resetHooksOnUnwind(next);
      var fiber = next;
      fiber === hydrationParentFiber &&
        (isHydrating
          ? (popToNextHostParent(fiber),
            5 === fiber.tag &&
              null != fiber.stateNode &&
              (nextHydratableInstance = fiber.stateNode))
          : (popToNextHostParent(fiber), (isHydrating = !0)));
    default:`;

test('each React build Next bundles for the browser has its replayed element start from its own place again', () => {
 for (const path of builds) {
  const fixed = run(readFileSync(path, 'utf8'), path);
  assert.match(fixed, /case 5:\n\s*resetHooksOnUnwind\((next|unitOfWork)\);\n\s*var fiber = \1;\n[\s\S]{0,400}?\(nextHydratableInstance = fiber\.stateNode\)\)/, path);
  assert.equal(fixed.split('nextHydratableInstance = fiber.stateNode').length, 2, `${path}: fixed once`);
 }
});

test('the production build is fixed exactly as React fixed it', () => {
 const path = builds[0];
 assert.ok(run(readFileSync(path, 'utf8'), path).includes(upstream));
});

test('a build that already has the fix is left as it is', () => {
 const source = `function replaySuspendedUnitOfWork(unitOfWork) {\n  switch (next.tag) {\n${upstream}\n  }\n}`;
 assert.equal(run(source), source);
});

test('a React whose text is neither stops the build, so an update of Next is looked at', () => {
 assert.throws(() => run('function replaySuspendedUnitOfWork(unitOfWork) { switch (next.tag) { case 5: somethingElse(); } }'), /#2813/);
});
