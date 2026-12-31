import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { ephemeralPorts, ownAddress } from './lane.mjs';

// #2150: every test's server takes the port the OS hands it — listen(0), then server.address().port. `node --test` runs
// every file at once, and the browser suite one on each lane: a port picked from a number range or at random can be another
// file's server, and a request then reaches it and is reset. A port worked out from another (the first server's port plus
// 1001) is the same guess, and collided in the merge queue (#2475). A port asked for and let go can be handed to another
// file before the process told it listens (#5627, #5634), so a process told its port before it starts is given
// ownAddress() (tests/lane.mjs). A browser spec's fake that a lane's app calls listens on that lane's own address
// (tests/lane.mjs, `…HostOf()`), on its fixed port.
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = `${dir}/${entry.name}`;
 return entry.isDirectory() ? files(path) : /\.(?:mjs|ts)$/.test(entry.name) ? [path] : [];
}).sort();
// A port let go, over line breaks: handed on by the callback of its server's close, or read from a server that the next
// statement closes.
const letGo = [
 /\bclose\(\s*(?:\(\w*\)|\w+)\s*=>\s*\{?\s*\w+\([^()\n]*\b(?:port|\w*Port)\b[^()\n]*\)/g,
 /\b(?:const|let|var)\s+(?:port|\w*Port|\{\s*port\s*\})\s*=[^;\n]*?\b(\w+)\b[^;\n]*;\s*(?:await\b[^;\n]*?)?\b\1\.close\(/g,
];
const lineOf = (text, offset) => text.slice(0, offset).split('\n').length;
/** Every line of a test or its helper that picks its own port, as `file:line: what`. */
const portPickProblems = (read, list = files('tests')) => {
 const picked = [];
 for (const file of list) {
  const text = read(file);
  const letGoAt = new Set(letGo.flatMap(form => [...text.matchAll(form)].map(found => lineOf(text, found.index + found[0].lastIndexOf('close(')))));
  for (const [index, line] of text.split('\n').entries()) {
   const at = `${file}:${index + 1}`;
   if (/\bport\b[^\n]*Math\.random\(\)|Math\.random\(\)[^\n]*\bport\b/.test(line)) picked.push(`${at}: a port picked at random`);
   else if (/\b\w*[pP]ort\s*\+\s*[0-9]{2,}/.test(line)) picked.push(`${at}: a port worked out from another port`);
   else if (/\blisten\(\s*[1-9][0-9]*(?!\d|\s*,\s*\w+HostOf\()/.test(line)) picked.push(`${at}: a fixed port listened on`);
   else if (/\b(?:const|let|var)\s+port\s*=\s*[0-9]/.test(line)) picked.push(`${at}: a fixed port`);
   else if (letGoAt.has(index + 1)) picked.push(`${at}: a port let go for another to take`);
  }
 }
 return picked;
};

test('a port from a range, a fixed number, a sum with another port or one let go is named, and the OS\'s own, a listener on 0 and a fake on its lane\'s address pass', () => {
 // The bad forms are built from pieces so that a grep for them under tests/ stays empty.
 const sample = {
  'tests/fixed.test.mjs': `const po${'rt'}=8080;\nawait new Promise(resolve=>server.listen(${'8080'},resolve));`,
  'tests/free.test.mjs': 'await new Promise(resolve=>server.listen(0,resolve));\nconst port=server.address().port;',
  'tests/let-go.test.mjs': `const { port } = probe.address(); probe.clo${'se'}(() => resolve(port));`,
  'tests/let-go-block.test.mjs': `probe.clo${'se'}(() => { resolve(port); });\nprobe.clo${'se'}(() => {\n resolve(port);\n});\nprobe.clo${'se'}(() => resolve({ port }));`,
  'tests/not-a-port.spec.ts': `const report = await run.report(); await run.clo${'se'}();\nrun.clo${'se'}(() => resolve(report));`,
  'tests/let-go-next.spec.ts': `const port = portOf(probe);\nawait new Promise(done => probe.clo${'se'}(done));`,
  'tests/lane-fake.spec.ts': `fake.listen(${'8646'},photosHostOf(),()=>resolve());`,
  'tests/random.test.mjs': `const po${'rt'}=19000+Math.floor(Math.random()*1000);`,
  'tests/sum.test.mjs': `const coverPo${'rt'}=po${'rt'}+1001;\nawait new Promise(resolve=>server.listen(coverPort,resolve));`,
 };
 assert.deepEqual(portPickProblems(file => sample[file] ?? '', Object.keys(sample)), [
  'tests/fixed.test.mjs:1: a fixed port',
  'tests/fixed.test.mjs:2: a fixed port listened on',
  'tests/let-go.test.mjs:1: a port let go for another to take',
  'tests/let-go-block.test.mjs:1: a port let go for another to take',
  'tests/let-go-block.test.mjs:2: a port let go for another to take',
  'tests/let-go-block.test.mjs:5: a port let go for another to take',
  'tests/let-go-next.spec.ts:2: a port let go for another to take',
  'tests/random.test.mjs:1: a port picked at random',
  'tests/sum.test.mjs:1: a port worked out from another port',
 ]);
});

test('no test, browser spec or helper picks its own port', () => {
 assert.deepEqual(portPickProblems(file => readFileSync(file, 'utf8')), []);
});

test('ownAddress gives each call and each process its own address, on a port the OS hands to nobody (#5627)', () => {
 const ask = "import { ownAddress } from './tests/lane.mjs'; process.stdout.write(ownAddress().host);";
 const mine = [ownAddress(), ownAddress()];
 assert.notEqual(mine[0].address, mine[1].address);
 for (const { host, port } of mine) {
  assert.match(host, /^127\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/, 'loopback, and no lane\'s address');
  assert.ok(port > 1024 && port < Number(ephemeralPorts.split('-')[0]), `${port} is one the OS hands out`);
 }
 // Another process that is alive at the same time as this one, as another test file's is.
 assert.notEqual(execFileSync(process.execPath, ['--input-type=module', '-e', ask], { encoding: 'utf8' }), mine[0].host);
});
