import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitingSaid } from '../desktop/src/address.mjs';
import { newer, newestWithProgram, programFile, programSaid } from '../desktop/src/release.mjs';
import { countOf, heard, linesOf } from '../desktop/src/waiting.mjs';

// What the Desktop program makes of what it is told, apart from its window: what waits in each install (#5797) and which
// release carries a newer program (#5798). The program itself is desktop/tests/.
const thing=(key,since='2026-01-02T10:00:00.000Z')=>({key,who:'Mira',what:'A thing',since,address:'/c/a/approvals'});
const company=(things,given={})=>({company:'a',name:'A Company',count:things.length,unread:[],things,...given});
const read=(companies,person='nour')=>/** @type {const} */({state:'read',person,companies});

test('what waits at the first answer is no news, and only what was not there before is', () => {
 const first=heard(undefined,read([company([thing('one')])]));
 assert.deepEqual(first.fresh,[]);
 const second=heard(first.held,read([company([thing('one'),thing('two')])]));
 assert.deepEqual(second.fresh,['a two']);
 // Answered and asked again, it is new again.
 const gone=heard(second.held,read([company([thing('two')])]));
 assert.deepEqual(heard(gone.held,read([company([thing('one'),thing('two')])])).fresh,['a one']);
 // Another person signed in: their list is no news to them either.
 assert.deepEqual(heard(second.held,read([company([thing('three')])],'sam')).fresh,[]);
});

test('an install that does not answer keeps what it last said, marked, and one signed out keeps nothing', () => {
 const {held}=heard(undefined,read([company([thing('one')])]));
 const silent=heard(held,{state:'noAnswer'});
 assert.equal(countOf(silent.held),1);
 assert.deepEqual(linesOf([['x',silent.held]]).map(line=>line.stale),[true]);
 // What came while it was silent is news once it answers.
 assert.deepEqual(heard(silent.held,read([company([thing('one'),thing('two')])])).fresh,['a two']);
 for(const state of /** @type {const} */(['signedOut','behind'])) assert.deepEqual(heard(held,{state}),{held:{state,person:null,companies:[],known:null},fresh:[]});
 // Of a Company read in part, what was there before of the part that was not read is kept, marked; an answered row is gone.
 const both=heard(undefined,read([company([thing('one'),thing('task:a')])])).held, part=(/** @type {any[]} */ things,/** @type {string[]} */ unread)=>read([company(things,{count:null,unread})]);
 const some=heard(both,part([thing('two')],['tasks']));
 assert.deepEqual([linesOf([['x',some.held]]).map(line=>[line.key,line.stale]),some.fresh],[[['x a two',false],['x a task:a',true]],['a two']]);
 // Read whole for the first time later, what was there all along is no news, and what came since is.
 const first=heard(undefined,part([],['tasks']),Date.parse('2026-01-05T00:00:00Z')).held;
 assert.deepEqual(heard(first,read([company([thing('task:old','2026-01-01T00:00:00Z'),thing('task:new','2026-01-06T00:00:00Z')])])).fresh,['a task:new']);
});

test('the list is every install\'s, the oldest first, each line with its own key', () => {
 const one=heard(undefined,read([company([thing('k','2026-01-03T00:00:00Z'),thing('j','2026-01-01T00:00:00+02:00')])])).held, other=heard(undefined,read([company([thing('k','2026-01-02T00:00:00Z')])])).held;
 assert.deepEqual(linesOf([['x',one],['y',other],['z',undefined]]).map(line=>line.key),['x a j','y a k','x a k']);
});

test('an address an install says is a path of its own, whatever it wrote', () => {
 const said=address=>waitingSaid(JSON.stringify({person:'p',companies:[{company:'a',name:'A',count:1,things:[{...thing('k'),address}]}]}))?.companies[0].things.map(one=>one.address);
 assert.deepEqual(said('/c/a/approvals?card=t#x'),['/c/a/approvals?card=t#x']);
 for(const address of ['https://elsewhere.example/a','//elsewhere.example','/\\elsewhere.example','javascript:alert(1)',undefined]) assert.ok(said(address)?.every(one=>one.startsWith('/')&&new URL(`https://own.example${one}`).origin==='https://own.example'),String(address));
 for(const body of ['','null','[]','{}','{"person":1,"companies":[]}','{"person":"p"}']) assert.equal(waitingSaid(body),null,body);
 assert.deepEqual(waitingSaid('{"person":"p","companies":[null,{"company":"a"},{"company":"b","things":[{},{"key":"k","address":"/","since":"no"}]}]}'),{person:'p',companies:[{company:'b',name:'b',count:null,unread:[],things:[]}]});
});

const asset=(name,at='https://files.example')=>({name,browser_download_url:`${at}/${name}`});
const release=(version,given={})=>({tag_name:`v${version}`,draft:false,prerelease:false,assets:[asset('install.sh'),asset(programFile),asset(`gtmworks-setup-${version}.exe`)],...given});
test('the newest program is the highest release that carries one', () => {
 assert.deepEqual([newer('0.10.0','0.9.9'),newer('0.9.9','0.10.0'),newer('1.0.0','1.0.0'),newer('x','1.0.0')],[true,false,false,false]);
 const listed=[release('0.9.9'),release('0.10.0'),release('0.11.0',{assets:[asset('install.sh')]}),release('0.12.0',{draft:true}),release('0.13.0',{prerelease:true}),{tag_name:'nightly'},null];
 assert.equal(newestWithProgram(listed)?.version,'0.10.0');
 for(const none of [[],{message:'rate limit'},null]) assert.equal(newestWithProgram(none),null);
});

test('the file a release is given is the one the program reads, and one that names anything else is not taken', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-desktop-release-')); t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const bytes='an installer', out=join(directory,'out'), tree='a'.repeat(40);
 writeFileSync(join(directory,'gtmworks-setup-0.10.0.exe'),bytes);
 const wrote=spawnSync(process.execPath,['scripts/desktop-release.mjs',directory,'0.10.0',tree,out],{encoding:'utf8'});
 assert.equal(wrote.status,0,wrote.stderr);
 assert.equal(readFileSync(join(out,'gtmworks-setup-0.10.0.exe'),'utf8'),bytes);
 const body=readFileSync(join(out,programFile),'utf8'), found=newestWithProgram([release('0.10.0')]), said=JSON.parse(body);
 assert.equal(said.tree,tree);
 const sha512=createHash('sha512').update(bytes).digest('hex');
 assert.deepEqual(programSaid(body,found),{version:'0.10.0',file:'gtmworks-setup-0.10.0.exe',size:bytes.length,sha512,url:'https://files.example/gtmworks-setup-0.10.0.exe'});
 for(const wrong of [{version:'0.11.0'},{file:'install.sh'},{file:'../x.exe'},{size:0},{sha512:'short'}]) assert.equal(programSaid(JSON.stringify({...said,...wrong}),found),null,JSON.stringify(wrong));
 const http=newestWithProgram([release('0.10.0',{assets:[asset(programFile),asset('gtmworks-setup-0.10.0.exe','http://files.example')]})]);
 assert.equal(programSaid(body,http),null);
 assert.equal(spawnSync(process.execPath,['scripts/desktop-release.mjs',directory,'0.10.0']).status,2);
});
