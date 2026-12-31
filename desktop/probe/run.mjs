import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { createRequire } from 'node:module';
const exe = createRequire(import.meta.url)('electron'), wait = ms => new Promise(d => setTimeout(d, ms));
const short = () => mkdtempSync(join(tmpdir(), 'p-')), long = () => realpathSync.native(short());
const cases = { 'min.cjs long': ['min.cjs', long()], 'min.cjs short': ['min.cjs', short()], 'min.mjs long': ['min.mjs', long()], 'ours long': ['ours.mjs', long()], 'ours short': ['ours.mjs', short()], 'ours long inspect': ['ours.mjs', long(), '--inspect=0', '--remote-debugging-port=0'] };
await Promise.all(Object.entries(cases).map(async ([name, [main, dir, ...more]]) => {
  const OUT = join(short(), 'log'); writeFileSync(OUT, '');
  const go = () => spawn(exe, [...more, resolve(import.meta.dirname, main), `--user-data-dir=${dir}`], { stdio: 'ignore', env: { ...process.env, OUT } });
  const one = go(); await wait(15000); const two = go(); let code = 'still running'; two.on('exit', c => { code = c; }); await wait(12000);
  console.log(`== ${name}\n${readFileSync(OUT, 'utf8')}second exit: ${code}`); one.kill(); two.kill();
}));
process.exit();
