import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { personAction, pollHeader } from '../lib/person-use.mjs';

// #2889, ADR 0058: an automatic update waits for a quiet hour, and quiet means no person's action in the app. A request a
// person makes (a message, a click that writes, opening a page) is an action; an open tab that only polls is not.
const request=(method,headers={})=>({method,headers:new Headers(headers)});

test('a click that writes and a message sent are a person\'s action', () => {
 for(const method of ['POST','PUT','PATCH','DELETE']) assert.equal(personAction(request(method,{'sec-fetch-mode':'cors'})),true,method);
 // A server action is a POST from the page.
 assert.equal(personAction(request('POST',{'next-action':'abc'})),true);
});

test('opening a page is a person\'s action, typed, reloaded or followed from outside the app', () => {
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-fetch-dest':'document'})),true);
 // Through the Device app's service worker, which asks in the browser's place (#5796).
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-fetch-dest':'empty'})),true);
 // A page followed inside the app reaches the proxy as a page's fetch, its Next headers taken off: the page says
 // it moved with a POST of its own (lib/install-use.tsx), which is use.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'cors','sec-fetch-dest':'empty'})),false);
 assert.equal(personAction(request('POST',{'sec-fetch-mode':'cors'})),true);
});

test('an open tab that only polls is not use', () => {
 // A page's POST on a timer following a sign-in until it is connected says it is a poll.
 assert.equal(personAction(request('POST',{'sec-fetch-mode':'cors',[pollHeader]:'1'})),false);
 // A page's own reads on a timer: fetch GETs, the conversation's stream, a HEAD.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'cors','sec-fetch-dest':'empty'})),false);
 assert.equal(personAction(request('GET',{accept:'text/event-stream'})),false);
 assert.equal(personAction(request('HEAD',{'sec-fetch-mode':'navigate'})),false);
 // The browser's own prefetch of a page a link may lead to.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-purpose':'prefetch'})),false);
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate',purpose:'prefetch'})),false);
 // A frame or an image the page loads is not a page opened.
 assert.equal(personAction(request('GET',{'sec-fetch-mode':'navigate','sec-fetch-dest':'iframe'})),false);
 assert.equal(personAction(request('GET',{'sec-fetch-dest':'image'})),false);
});

// A server action is always a POST, so one called on a timer is a person who never stops pressing: an open Settings ›
// Members kept every automatic update waiting (#3993), and an action that is lost says so on the page each time
// (lib/failure-notice.tsx). What a page asks again by itself is a route's GET.
/** The server actions a source calls by itself on a timer: in a setInterval, or a setTimeout that sets itself again. */
function actionsOnTimers(text,isAction) {
 const file=ts.createSourceFile('page.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const actions=new Set(), named=new Map(), found=new Set();
 const walk=(node,see)=>{ see(node); ts.forEachChild(node,child=>walk(child,see)); };
 walk(file,node=>{
  if(ts.isImportDeclaration(node)&&isAction(node.moduleSpecifier.text)) for(const each of node.importClause?.namedBindings?.elements??[]) actions.add(each.name.text);
  if(ts.isFunctionDeclaration(node)&&node.name) named.set(node.name.text,node);
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer) named.set(node.name.text,node.initializer);
 });
 // Everything a callback names, through the page's own functions.
 const reached=start=>{ const names=new Set(), queue=[start]; while(queue.length) walk(queue.pop(),node=>{ if(ts.isIdentifier(node)&&!names.has(node.text)) { names.add(node.text); if(/^(function|\(|async|use)/.test(named.get(node.text)?.getText()??'')) queue.push(named.get(node.text)); } }); return names; };
 walk(file,node=>{
  if(!ts.isCallExpression(node)||!node.arguments[0]) return;
  const timer=node.expression.getText().replace(/^(window|globalThis)\./,'');
  if(timer!=='setInterval'&&timer!=='setTimeout') return;
  const names=reached(node.arguments[0]);
  if(timer==='setTimeout'&&!(ts.isIdentifier(node.arguments[0])&&named.has(node.arguments[0].text)&&/\bsetTimeout\(\s*\w+/.test(named.get(node.arguments[0].text).getText())&&reached(named.get(node.arguments[0].text)).has(node.arguments[0].text))) return;
  for(const name of names) if(actions.has(name)) found.add(name);
 });
 return [...found];
}
test('no page calls a server action on a timer', () => {
 const from="import { readIt } from './it-actions';\n", isIt=(/** @type {string} */ name)=>name==='./it-actions';
 assert.deepEqual(actionsOnTimers(`${from}setInterval(()=>void readIt(1),9);`,isIt),['readIt']);
 assert.deepEqual(actionsOnTimers(`${from}const ask=async()=>{ await readIt(1); setTimeout(ask,9); }; setTimeout(ask,9);`,isIt),['readIt']);
 assert.deepEqual(actionsOnTimers(`${from}const save=()=>readIt(1); setTimeout(save,9);`,isIt),[],'a save that waits a moment is the person\'s own');
 const root=new URL('../',import.meta.url).pathname, seen=new Map();
 const isAction=(/** @type {string} */ from,/** @type {string} */ name)=>{
  if(!/^(@\/|\.)/.test(name)) return false;
  const base=name.startsWith('@/')?join(root,name.slice(2)):join(dirname(from),name);
  if(!seen.has(base)) { const path=[base,`${base}.ts`,`${base}.tsx`].find(each=>/\.tsx?$/.test(each)&&existsSync(each)); seen.set(base,!!path&&/^['"]use server['"]/.test(readFileSync(path,'utf8'))); }
  return seen.get(base);
 };
 const pages=['app','components','lib'].flatMap(folder=>readdirSync(join(root,folder),{recursive:true}).map(each=>join(root,folder,String(each)))).filter(each=>/\.tsx?$/.test(each));
 const on=pages.flatMap(page=>{ const text=readFileSync(page,'utf8'); return /\bset(Interval|Timeout)\(/.test(text)?actionsOnTimers(text,name=>isAction(page,name)).map(name=>`${page.slice(root.length)}: ${name}`):[]; });
 assert.deepEqual(on,[],'ask a route\'s GET instead (app/api/members-live/route.ts)');
});
