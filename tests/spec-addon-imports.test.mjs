import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// #3538, #5340: Playwright compiles what a spec imports to CommonJS and keeps that copy for the whole run, so a later
// spec's native import of the Plan board's store was handed a compiled module with none of its names. The config leaves the
// Add-on's modules as written (`build.external`). The real playwright.config.ts runs here over stand-in specs, with no web
// server, one after the other in one worker, as a shard's lane runs them: what each way in loads first, then the store.
test('a spec reads the Add-on\'s store after another has imported its modules, by themselves or through the app\'s lib', t => {
 const output = resolve('test-results');
 mkdirSync(output, { recursive: true });
 const dir = mkdtempSync(join(output, 'addon-imports-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 copyFileSync('package.json', join(dir, 'package.json'));
 // tests/lane.mjs, which the config imports, reads the stack's ports from the repository root's Supabase config.
 mkdirSync(join(dir, 'supabase'));
 copyFileSync('supabase/config.toml', join(dir, 'supabase/config.toml'));
 symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
 mkdirSync(join(dir, 'tests'));
 writeFileSync(join(dir, 'playwright.config.ts'), `import base from ${JSON.stringify(resolve('playwright.config.ts'))};
export default { ...base, webServer: undefined, workers: 1, reporter: 'list' };
`);
 const spec = (name, text) => writeFileSync(join(dir, 'tests', name), `import { test, expect } from '@playwright/test';\n${text}`);
 spec('a-through-lib.spec.ts', `import { settingsSections } from ${JSON.stringify(resolve('lib/settings-sections.mjs'))};
test('through the app', () => { expect(settingsSections).toBeTruthy(); });
`);
 spec('b-by-itself.spec.ts', `import { largestFile } from ${JSON.stringify(resolve('addons/plan-board/contract.mjs'))};
test('by itself', () => { expect(largestFile).toBeGreaterThan(0); });
`);
 spec('c-store.spec.ts', `test('the store', async () => { expect((await import(${JSON.stringify(pathToFileURL(resolve('addons/plan-board/db.mjs')).href)})).boardStore).toBeInstanceOf(Function); });
`);
 const run = spawnSync(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test', '--project=functional'], { cwd: dir, encoding: 'utf8', timeout: 60000, env: { ...process.env, NODE_TEST_CONTEXT: undefined, GTMWORKS_TEST_LANES: undefined } });
 assert.equal(run.status, 0, run.stdout + run.stderr);
 assert.match(run.stdout, /3 passed/);
});
