import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

// #2939: browser specs each copied the same setup by hand, and one that forgot a copy failed for a reason that had nothing
// to do with its test (#3019, #3020, #3053). Each piece is now said once, and a spec that copies it again fails here:
//  - a Company's shared space comes from `giveSharedSpace` (tests/shared-space.ts), never a hand-built `cs-` profile and
//    `company_shared_spaces` row;
//  - gtmworks's plugin is loaded by the fake Engine from its start, as on every install (tests/fake-hermes.mjs
//    `bundledPlugin`), so no test turns it on;
//  - an Engine read held until the test lets it go comes from `holdManaged` (tests/hold-managed.ts), released in a
//    `finally`; a spec sets `managedDelay` itself only to slow a read by a number of milliseconds.
const specFiles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
 entry.isDirectory() ? specFiles(`${dir}/${entry.name}`) : entry.name.endsWith('.spec.ts') ? [`${dir}/${entry.name}`] : []).sort();
const specs = specFiles('tests').map(path => ({ path, text: readFileSync(path, 'utf8') }));
const nodeTests = readdirSync('tests').filter(name => name.endsWith('.test.mjs')).sort()
 .map(name => ({ path: `tests/${name}`, text: readFileSync(`tests/${name}`, 'utf8') }));
const linesMatching = (files, pattern) => files.flatMap(({ path, text }) =>
 text.split('\n').flatMap((line, at) => pattern.test(line) ? [`${path}:${at + 1}: ${line.trim()}`] : []));

// These start with the shared space's profile and no recorded space, and set the profile themselves:
//  - settings-engine-fanout.spec.ts measures Settings so; with the space a real Company has, its Models section is not done
//    within its second (#3109);
//  - settings-providers-reads.spec.ts reads an Owner's Models before the worker records the space (#3020, #2997), then
//    records it with giveSharedSpace.
const noRecordedSpace = new Set(['tests/settings-engine-fanout.spec.ts', 'tests/settings-providers-reads.spec.ts']);
test('no spec records a Company\'s shared space by hand: giveSharedSpace gives it', () => {
 assert.deepEqual(linesMatching(specs, /insert into public\.company_shared_spaces|record_shared_space\(/), []);
 // The space's profile set by name, or in a loop over the Company's profiles that names it (learning.spec.ts did so).
 assert.deepEqual(linesMatching(specs.filter(({ path }) => !noRecordedSpace.has(path)), handBuiltSpace), []);
});

const handBuiltSpace = /profiles\.set\(\s*(?:`cs-|space\b)|\[[^\]]*(?:`cs-|\bspace\b)[^\]]*\]\)\s*(?:\w+\.)*profiles\.set\(/;
test('the shared-space check finds the space set by name and in a loop over profiles', () => {
 assert.ok(handBuiltSpace.test(" fake.settings.profiles.set(space,{soul:''});"));
 assert.ok(handBuiltSpace.test(" for(const name of [profile,writerProfile,space]) fake.settings.profiles.set(name,{key:name===space?null:key});"));
 assert.ok(!handBuiltSpace.test(" for(const name of [profile,writerProfile]) fake.settings.profiles.set(name,{soul:''});"));
 assert.ok(!handBuiltSpace.test(" fake.settings.profiles.set(profile,{config:{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}}});"));
});

test('no test turns gtmworks\'s plugin on: the fake Engine starts with it, as every install does', () => {
 // A test of an Engine without the plugin turns it off, and may turn it back on.
 const turningOff = [...specs, ...nodeTests].filter(({ text }) => !/bundledPlugin\s*=\s*false/.test(text));
 assert.deepEqual(linesMatching(turningOff, /bundledPlugin\s*=\s*true/), []);
 assert.match(readFileSync('tests/fake-hermes.mjs', 'utf8'), /^\s*bundledPlugin:true,/m);
});

// The held read of tests/settings-engine-wait.spec.ts answers at last on a deadline the runtime keeps, as a slow Engine
// does (#971): a hold of its own shape, not one a test lets go.
const ownHold = new Set(['tests/settings-engine-wait.spec.ts']);
test('a spec holds an Engine read with holdManaged, and sets managedDelay itself only to a number of milliseconds', () => {
 const statements = specs.filter(({ path }) => !ownHold.has(path)).flatMap(({ path, text }) =>
  // Each is one line: what follows `managedDelay=` to the line's end.
  [...text.matchAll(/managedDelay\s*=(?!=)(.*)$/gm)].map(match => ({ where: `${path}: ${match[0].trim().slice(0, 160)}`, value: match[1].trim() })));
 assert.ok(statements.length > 0, 'the specs that slow a read are read');
 assert.deepEqual(statements.filter(({ value }) => !isDelay(value)).map(({ where }) => where), []);
});

// A delay is `null`, or a callback written on its line whose every answer is a number of milliseconds or null: each
// `return` and each branch of a `?:`, read by the TypeScript parser (a promise answered on any path is a hold, though
// another path answers a number).
const answers = node => ts.isConditionalExpression(node) ? [...answers(node.whenTrue), ...answers(node.whenFalse)]
 : ts.isParenthesizedExpression(node) ? answers(node.expression) : [node];
const isDelay = value => {
 if (/^null;/.test(value)) return true;
 const file = ts.createSourceFile('delay.ts', `const delay = ${value.replace(/;\s*$/, '')};`, ts.ScriptTarget.Latest, true);
 const callback = file.statements.length === 1 && ts.isVariableStatement(file.statements[0])
  ? file.statements[0].declarationList.declarations[0].initializer : undefined;
 if (file.parseDiagnostics?.length || !callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return false;
 // An `async` callback answers a promise whatever it returns.
 if (callback.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword)) return false;
 const results = [];
 const visit = node => {
  if (ts.isReturnStatement(node)) results.push(...(node.expression ? answers(node.expression) : [node]));
  else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
 };
 if (ts.isBlock(callback.body)) ts.forEachChild(callback.body, visit); else results.push(...answers(callback.body));
 return results.length > 0 && results.every(node => ts.isNumericLiteral(node) || node.kind === ts.SyntaxKind.NullKeyword);
};
test('the delay check passes a number of milliseconds and refuses a promise on any path', () => {
 for(const delay of ['null;', '()=>3000;', "(method,path)=>method==='GET'&&path.startsWith('/api/x')?5000:null;",
  "(method,path)=>{ if(method==='GET') { held=true; return 5000; } return null; };"]) assert.ok(isDelay(delay), delay);
 for(const hold of ["(method)=>{ if(method==='GET') return gate; return 100; };", "(method)=>method==='GET'?gate:null;",
  "(method,path)=>{ if(match(method,path)) { held++; return wait; } return null; };",
  "method=>method==='GET'?gate:method==='POST'?5000:null;", "method=>{", "async () => { await gate; return null; };",
  "async () => 3000;", "async function() { return 3000; };"]) assert.ok(!isDelay(hold), hold);
});
