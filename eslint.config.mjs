import { defineConfig, globalIgnores } from 'eslint/config';
import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

// Every rule of the installed eslint-plugin-react-hooks fails the lint (#2750), the dependency rule and the compiler-readiness
// rules alike: a hook with a missing dependency, a render that sets state or a callback that changes every render is refused
// in seconds, not found a week later as a flaky test (#2225). The rules come from the plugin eslint-config-next registers, so
// a newer plugin's new rule is on at once. Two are left out: `todo` and `invariant` are the compiler saying a piece of syntax
// (a try with a finally, `??=`, a dynamic import) is one it does not handle yet, which is no fault of the code written.
// A violation whose fix is not mechanical keeps an inline `eslint-disable` that tests/react-hooks-lint.test.mjs counts against
// lib/react-hooks-baseline.json: the baseline may only shrink.
const hooks = next.find(config => config.plugins?.['react-hooks'])?.plugins['react-hooks'];
const compilerLimits = ['todo', 'invariant'];
const rules = Object.fromEntries(Object.keys(hooks.rules).filter(rule => !compilerLimits.includes(rule)).map(rule => [`react-hooks/${rule}`, 'error']));
export default defineConfig([...next, ...ts, globalIgnores(['.next/**', 'desktop/dist/**']), { rules },
  // The Plan board's page is plain JavaScript no type check reads: a name its modules use and never declare is a page error.
  { files: ['addons/plan-board/public/page/**/*.js'], rules: { 'no-undef': 'error' } }]);
