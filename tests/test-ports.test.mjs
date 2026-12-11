import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// #2150: every node test's server takes the port the OS hands it — listen(0), then server.address().port — and a process
// told its port before it starts asks the OS for one first (tests/plan-board-addon.test.mjs freePort). `node --test` runs
// every file at once: a port picked from a number range or at random can be another file's server, and a request then
// reaches it and is reset.
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = `${dir}/${entry.name}`;
 return entry.isDirectory() ? files(path) : entry.name.endsWith('.test.mjs') ? [path] : [];
}).sort();
/** Every line of a node test that picks its own port, as `file:line: what`. */
const portPickProblems = (read, list = files('tests')) => {
 const picked = [];
 for (const file of list) for (const [index, line] of read(file).split('\n').entries()) {
  const at = `${file}:${index + 1}`;
  if (/\bport\b[^\n]*Math\.random\(\)|Math\.random\(\)[^\n]*\bport\b/.test(line)) picked.push(`${at}: a port picked at random`);
  else if (/\blisten\(\s*[1-9][0-9]*/.test(line)) picked.push(`${at}: a fixed port listened on`);
  else if (/\b(?:const|let|var)\s+port\s*=\s*[0-9]/.test(line)) picked.push(`${at}: a fixed port`);
 }
 return picked;
};

test('a port from a range or a fixed number is named, and the OS\'s own and a listener on 0 pass', () => {
 // The bad forms are built from pieces so that a grep for them under tests/ stays empty.
 const sample = {
  'tests/fixed.test.mjs': `const po${'rt'}=8080;\nawait new Promise(resolve=>server.listen(${'8080'},resolve));`,
  'tests/free.test.mjs': 'await new Promise(resolve=>server.listen(0,resolve));\nconst port=server.address().port;',
  'tests/random.test.mjs': `const po${'rt'}=19000+Math.floor(Math.random()*1000);`,
 };
 assert.deepEqual(portPickProblems(file => sample[file] ?? '', Object.keys(sample)), [
  'tests/fixed.test.mjs:1: a fixed port',
  'tests/fixed.test.mjs:2: a fixed port listened on',
  'tests/random.test.mjs:1: a port picked at random',
 ]);
});

test('no node test picks its own port', () => {
 assert.deepEqual(portPickProblems(file => readFileSync(file, 'utf8')), []);
});
