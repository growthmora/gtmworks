import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import nextConfig from '../next.config.mjs';

// #2751: the React Compiler memoises the whole app, in Next's build and in the component tests' build alike, so a callback
// or a value keeps its identity between renders with no hand-written useCallback and a store fed from an effect cannot
// loop on a new one each render (#2225). It rewrites code a person wrote for plain React, and two forms it rewrites wrongly
// (babel-plugin-react-compiler 1.0) are barred here, each with the line that does the same safely:
//  - a read whose value nothing uses is dropped as dead code, so `void el.offsetWidth` no longer forces the layout an
//    animation restart needs: call `reflow(el)` (lib/motion.ts);
//  - a postfix update of a member used as a value (`next(ref.current++)`) is made a prefix one, so the value is one
//    too many: take the value in its own statement first;
//  - a hook is a call whose name is `use` followed by a capital or a digit (#2829), so a member named otherwise that calls
//    one (`store = {use: () => useSyncExternalStore(…)}`) is called as a plain function: `store.use()` in a render is
//    kept from the first draw and never sees the store change. Name the hook `useStore` and export it on its own.
const roots = ['app', 'components', 'lib'];
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = `${dir}/${entry.name}`;
 return entry.isDirectory() ? files(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
}).sort();
const sources = roots.flatMap(files);

/** Every line the compiler would rewrite wrongly, as `file:line: what`. */
const rewrittenWrongly = (read, list = sources) => {
 const found = [];
 const texts = list.map(file => [file, read(file)]);
 found.push(...hooksInMembers(texts));
 for (const [file, text] of texts) for (const [index, line] of text.split('\n').entries()) {
  const at = `${file}:${index + 1}`;
  if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
  if (/\bvoid\s+[\w$.?!]+\.(?:offset|client|scroll)(?:Width|Height|Top|Left)\b/.test(line)) found.push(`${at}: a layout read the compiler drops (call reflow)`);
  // A member updated as a statement of its own follows the start of a line, a `;`, a `{`, a `}`, an `)` of an `if` or an `else`; any
  // other place it stands (after `return`, `=`, `(`, `,`, an operator) uses the value the update gives.
  for (const update of line.matchAll(/[\w$\]\[?!]*\.\w+(?:\+\+|--)(?![\w-])/g)) {
   if (!/(?:^|[;{}]|\)|\belse)\s*$/.test(line.slice(0, update.index))) { found.push(`${at}: a postfix update of a member used as a value`); break; }
  }
 }
 return found;
};

const isHookName = name => /^use[A-Z0-9]/.test(name);
const isComponentName = name => /^[A-Z]/.test(name);
/** A name as written, a computed one included when it is a string (`['read']()`). */
const nameOf = node => {
 if (!node) return undefined;
 if (ts.isComputedPropertyName(node)) return nameOf(node.expression);
 return ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isPrivateIdentifier(node) ? node.text : undefined;
};
/** The member called: `store.use` and `store['use']` alike. */
const calledMember = callee => ts.isPropertyAccessExpression(callee) ? [callee.expression, callee.name.text]
 : ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) ? [callee.expression, callee.argumentExpression.text] : undefined;
/** The member a function is, when it is one: an object's or a class's method or property, through any parentheses. */
const memberOf = fn => {
 if (ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn) || ts.isSetAccessor(fn)) return { name: nameOf(fn.name), inClass: ts.isClassLike(fn.parent) };
 let parent = fn.parent;
 while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
 if (ts.isPropertyAssignment(parent)) return { name: nameOf(parent.name), inClass: false };
 if (ts.isPropertyDeclaration(parent)) return { name: nameOf(parent.name), inClass: true };
 return undefined;
};
/** The local names `react` is imported under as a whole (`import * as R`, `import React`), and `React` itself. */
const reactNamespaces = source => {
 const names = new Set(['React']);
 for (const statement of source.statements) {
  if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== 'react' || !statement.importClause) continue;
  const { name, namedBindings } = statement.importClause;
  if (name) names.add(name.text);
  if (namedBindings && ts.isNamespaceImport(namedBindings)) names.add(namedBindings.name.text);
 }
 return names;
};
const isHookCallee = name => name === 'use' || isHookName(name);
const isHookCall = (call, react) => {
 const callee = call.expression;
 if (ts.isIdentifier(callee)) return isHookCallee(callee.text);
 const member = calledMember(callee);
 return Boolean(member) && react.has(nameOf(member[0])) && isHookCallee(member[1]);
};
/**
 * The member a hook call is made for: the nearest enclosing member, past any callback in it (named or not), unless a
 * function named as a hook or a component comes first, which may call hooks itself.
 */
const memberCallingHook = node => {
 for (let fn = node.parent; fn; fn = fn.parent) {
  if (!ts.isFunctionLike(fn)) continue;
  const member = memberOf(fn);
  if (member && member.name !== undefined) return member;
  const own = nameOf(fn.name) ?? (ts.isVariableDeclaration(fn.parent) ? nameOf(fn.parent.name) : undefined);
  if (own !== undefined && (isHookName(own) || isComponentName(own))) return undefined;
 }
 return undefined;
};
/**
 * A hook called inside a member whose name is not a hook's, and a call of such a member (or of any member named `use`,
 * which never is a hook). An object's member named with a capital is a component, as the compiler reads it, and may
 * call hooks; a class's member never may.
 */
const hooksInMembers = texts => {
 const found = [], plainMembers = new Set(['use']), calls = [];
 for (const [file, text] of texts) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const react = reactNamespaces(source);
  const at = node => `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
  const visit = node => {
   if (ts.isCallExpression(node)) {
    const member = isHookCall(node, react) && memberCallingHook(node);
    if (member && !isHookName(member.name) && (member.inClass || !isComponentName(member.name))) {
     plainMembers.add(member.name);
     found.push(`${at(node)}: a hook called in the member \`${member.name}\`, which the compiler takes for a plain function (name it use…)`);
    }
    const called = calledMember(node.expression);
    if (called && !react.has(nameOf(called[0]))) calls.push([at(node), called[1]]);
   }
   ts.forEachChild(node, visit);
  };
  visit(source);
 }
 for (const [where, name] of calls) if (plainMembers.has(name)) found.push(`${where}: a call of the member \`${name}\`, which the compiler takes for a plain call (call a use… hook)`);
 return found;
};

test('a hook called in a member not named as a hook, and a call of such a member, are named; hooks named use… and components pass', () => {
 const sample = {
  'app/a.tsx': [
   'export const store={',
   ' use:()=>useSyncExternalStore(subscribe,read,read),',
   ' read(){ const [v]=useState(0); return v; },',
   ' set(next){ shared=next; },',
   '};',
   'class Box { get value(){ return React.useContext(Ctx); } }',
   'function Row(){ const {dragged}=store.use(); const v=store.read(); return null; }',
   'export const list={ rows(){ return ids.map(id=>useRow(id)); } };',
   'export const more={ wrapped:(()=>useState(0)), [\'keyed\'](){ return useState(0); }, named(){ return ids.map(function row(id){ return useRow(id); }); } };',
   'class Panel { Draw(){ return useState(0); } }',
   'function Other(){ store[\'use\'](); return Hooks.useContext(Ctx); }',
  ].join('\n'),
  'app/c.tsx': [
   'import * as Hooks from \'react\';',
   'export const aliased={ read(){ return Hooks.useSyncExternalStore(subscribe,read,read); } };',
  ].join('\n'),
  'app/b.tsx': [
   'export const useStore=()=>useSyncExternalStore(subscribe,read,read);',
   'export const hooks={ useStore:()=>useSyncExternalStore(subscribe,read,read), Row:()=>{ useState(0); return null; } };',
   'function Row(){ const value=use(promise); const {dragged}=useStore(); return React.use(ctx); }',
   'export const store={ set(next){ shared=next; listeners.forEach(fire=>fire()); } };',
  ].join('\n'),
 };
 assert.deepEqual(rewrittenWrongly(file => sample[file], Object.keys(sample)), [
  'app/a.tsx:2: a hook called in the member `use`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:3: a hook called in the member `read`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:6: a hook called in the member `value`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:8: a hook called in the member `rows`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:9: a hook called in the member `wrapped`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:9: a hook called in the member `keyed`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:9: a hook called in the member `named`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:10: a hook called in the member `Draw`, which the compiler takes for a plain function (name it use…)',
  'app/c.tsx:2: a hook called in the member `read`, which the compiler takes for a plain function (name it use…)',
  'app/a.tsx:7: a call of the member `use`, which the compiler takes for a plain call (call a use… hook)',
  'app/a.tsx:7: a call of the member `read`, which the compiler takes for a plain call (call a use… hook)',
  'app/a.tsx:11: a call of the member `use`, which the compiler takes for a plain call (call a use… hook)',
 ]);
});

test('a dropped layout read and a postfix update used as a value are named, and the safe forms pass', () => {
 const sample = {
  'app/a.tsx': [
   'region.classList.remove(\'on\'); void region.offsetWidth; region.classList.add(\'on\');',
   'const added=freshRow(nextRow.current++);',
   'retry=setTimeout(go,5000*2**failures.current++);',
   'return ref.current++;',
   'const id=count.current--;',
  ].join('\n'),
  'app/b.tsx': [
   'reflow(region);',
   'const id=nextRow.current; nextRow.current=id+1;',
   'count.current++;',
   'if(go) tries.current--; else rest();',
   'if(a) { b.current++; } else b.current--;',
   'const turn=++latest.current;',
  ].join('\n'),
 };
 assert.deepEqual(rewrittenWrongly(file => sample[file], Object.keys(sample)), [
  'app/a.tsx:1: a layout read the compiler drops (call reflow)',
  'app/a.tsx:2: a postfix update of a member used as a value',
  'app/a.tsx:3: a postfix update of a member used as a value',
  'app/a.tsx:4: a postfix update of a member used as a value',
  'app/a.tsx:5: a postfix update of a member used as a value',
 ]);
});

test('no file of the app holds a form the compiler rewrites wrongly', () => {
 assert.deepEqual(rewrittenWrongly(file => readFileSync(file, 'utf8')), []);
});

test('the compiler is on in the Next.js config and in the component tests\' build', () => {
 assert.equal(nextConfig.experimental.reactCompiler, true);
 const vitest = readFileSync('vitest.config.mts', 'utf8');
 assert.match(vitest, /reactCompilerPreset\(\)/);
 assert.match(vitest, /plugins:\s*\[react\(\),\s*babel\(/);
});
