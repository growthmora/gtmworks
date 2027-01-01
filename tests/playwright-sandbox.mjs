import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** A folder where the real playwright.config.ts runs stand-in specs with no web server, removed after the test: the
 * caller writes its specs under `tests/`. `changes` is the source of what else the sandbox's config sets over the real one.
 * @param {import('node:test').TestContext} t @param {string} name @param {string} changes */
export function playwrightSandbox(t, name, changes) {
 const output = resolve('test-results');
 mkdirSync(output, { recursive: true });
 const dir = mkdtempSync(join(output, `${name}-`));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 copyFileSync('package.json', join(dir, 'package.json'));
 // tests/lane.mjs, which the config imports, reads the stack's ports from the repository root's Supabase config.
 mkdirSync(join(dir, 'supabase'));
 copyFileSync('supabase/config.toml', join(dir, 'supabase/config.toml'));
 symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
 mkdirSync(join(dir, 'tests'));
 writeFileSync(join(dir, 'playwright.config.ts'), `import base from ${JSON.stringify(resolve('playwright.config.ts'))};
// A stand-in may have the name of a screen's spec (tests/doors.ts), and runs once all the same.
const projects = base.projects.map(project => project.name === 'device' ? { ...project, testMatch: /^$/ } : project);
export default { ...base, projects, webServer: undefined, ${changes} };
`);
 return dir;
}
