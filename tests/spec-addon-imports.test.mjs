import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

// #3538: Playwright compiles a spec's static imports to CommonJS, and once it has compiled the Plan board's contract.mjs
// (or a module whose imports reach it), a later spec's native import of the Add-on's store cannot read it. A spec reads
// such a module with `await import(pathToFileURL(resolve('addons/plan-board/…')).href)`, as tests/addons.spec.ts does.
// The Add-on modules whose imports do not reach contract.mjs (messages.mjs, shortcuts.mjs) stay a static import.
const addon = resolve('addons/plan-board');
const contract = resolve(addon, 'contract.mjs');
const sources = new Map();
const textAt = path => { if (!sources.has(path)) sources.set(path, readFileSync(path, 'utf8')); return sources.get(path); };
// The module specifiers a file imports or re-exports statically, read by the TypeScript parser so one written over several
// lines is read whole; a type-only import is erased before anything loads, so it is no static import.
const staticImports = (path, text) => {
 const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
 return file.statements.flatMap(node => {
  if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || node.isTypeOnly) return [];
  if (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) return [];
  if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) return [];
  return [{ specifier: node.moduleSpecifier.text, line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1 }];
 });
};
const reachesContract = (path, seen = new Set()) => {
 if (path === contract) return true;
 if (seen.has(path) || !existsSync(path)) return false;
 seen.add(path);
 return staticImports(path, textAt(path)).some(({ specifier }) => specifier.startsWith('.') && reachesContract(resolve(dirname(path), specifier), seen));
};
// The specs whose static import reaches contract.mjs, each with the native form it should use instead.
const refused = (path, text) => staticImports(path, text).flatMap(({ specifier, line }) => {
 if (!specifier.startsWith('.')) return [];
 const target = resolve(dirname(path), specifier);
 if (!target.startsWith(addon + sep) || !reachesContract(target)) return [];
 const from = relative(resolve('.'), target).split(sep).join('/');
 return [`${path}:${line}: static import of '${specifier}' reaches contract.mjs; read it with await import(pathToFileURL(resolve('${from}')).href), as tests/addons.spec.ts does`];
});
const specFiles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
 entry.isDirectory() ? specFiles(`${dir}/${entry.name}`) : entry.name.endsWith('.spec.ts') ? [`${dir}/${entry.name}`] : []).sort();

test('no spec statically imports the Plan board\'s contract.mjs or an Add-on module whose imports reach it', () => {
 assert.deepEqual(specFiles('tests').flatMap(path => refused(path, readFileSync(path, 'utf8'))), []);
});

test('the check refuses a static import that reaches contract.mjs and passes the native one, over a fixture spec', () => {
 const found = refused('tests/probe.spec.ts', "import { largestFile } from '../addons/plan-board/contract.mjs';\n");
 assert.equal(found.length, 1);
 assert.match(found[0], /^tests\/probe\.spec\.ts:1: /);
 assert.match(found[0], /await import\(pathToFileURL\(resolve\('addons\/plan-board\/contract\.mjs'\)\)\.href\), as tests\/addons\.spec\.ts does/);
 assert.deepEqual(refused('tests/probe.spec.ts', "test('probe', async () => {\n const { largestFile } = await import(pathToFileURL(resolve('addons/plan-board/contract.mjs')).href);\n});\n"), []);
 assert.equal(refused('tests/probe.spec.ts', "import { readMessage } from '../addons/plan-board/mail-in.mjs';\n").length, 1, 'mail-in.mjs imports contract.mjs');
 assert.equal(refused('tests/probe.spec.ts', "import type { largestFile } from '../addons/plan-board/contract.mjs';\n").length, 0, 'a type-only import is erased');
 assert.deepEqual(refused('tests/probe.spec.ts', "import { cataloguesOf } from '../addons/plan-board/messages.mjs';\nimport { shortcuts } from '../addons/plan-board/shortcuts.mjs';\n"), [], 'modules that do not reach contract.mjs stay allowed');
});
