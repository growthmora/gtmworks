import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The pages' switch step by step (#4495, ADR 0088): the real scripts/pages-switch.sh on containers played by
// tests/pages-switch-docker.mjs, which writes down any moment with two workers, two owners of the Plan board's timers or two
// holders of what the app holds. Real containers, people and Agents are the isolated proof's (./ci.sh install pages-switch).
const base=readFileSync('scripts/install-nginx.conf','utf8');
const compose=(/** @type {string} */ release,board=release)=>['web','worker'].map(service=>`  ${service}:\n    image: app@${release}\n`).join('')+`  plan-board:\n    image: board@${board}\n`;
const old=['gtmworks-install-web-1','gtmworks-install-plan-board-1','gtmworks-install-worker-1'], next=['gtmworks-install-web-2','gtmworks-install-plan-board-2'];

/** An install on the release `one` whose files are already the release `two`'s, as the installer has placed them.
 * @param {import('node:test').TestContext} t @param {{board?:string,world?:object}} [options] */
function install(t,{board='two',world={}}={}) {
 const root=mkdtempSync(join(tmpdir(),'pages-switch-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
 const dir=join(root,'gtmworks'), bin=join(root,'bin'); const at=(/** @type {string} */ name)=>join(dir,name);
 for(const folder of ['.engines/first','lib','scripts','supabase/migrations','.gtmworks-switch','.install-lock']) mkdirSync(at(folder),{recursive:true});
 mkdirSync(bin);
 writeFileSync(join(bin,'docker'),`#!/bin/sh\nexec "${process.execPath}" -- "${resolve('tests/pages-switch-docker.mjs')}" "$@"\n`,{mode:0o755});
 writeFileSync(join(bin,'sleep'),'#!/bin/sh\nexit 0\n',{mode:0o755});
 const put=(/** @type {string} */ release,boardOf=release)=>{ writeFileSync(at('docker-compose.install.yml'),compose(release,boardOf)); writeFileSync(at('install.sh'),`release_image=app@${release}\n`); writeFileSync(at('gtmworks.sh'),release);
  writeFileSync(at('scripts/install-nginx.conf'),base); writeFileSync(at('lib/of.mjs'),release); writeFileSync(at(`supabase/migrations/${release}.sql`),''); };
 put('one'); writeFileSync(at('.install-release'),'app@one\n'); writeFileSync(at('.gtmworks-version'),'main\n'); writeFileSync(at('.engines/.release'),'one\n'); writeFileSync(at('.engines/first/.env'),'ENGINE_PLUGIN_REVISION=aaaaaaaaaaaa\n');
 copyFileSync('scripts/pages-switch.sh',at('.gtmworks-switch/pages-switch.sh')); cpSync('scripts/pages-switch.sh',at('scripts/pages-switch.sh'));
 const file=join(root,'world.json');
 writeFileSync(file,JSON.stringify({log:[],broken:[],routes:[],route:base,containers:[
  {name:old[0],service:'web',image:'app@one',state:'running',phase:'holder',open:3},{name:old[1],service:'plan-board',image:'board@one',state:'running',timers:'held'},{name:old[2],service:'worker',image:'app@one',state:'running'}],...world}));
 const read=()=>JSON.parse(readFileSync(file,'utf8')); const change=(/** @type {(world:any)=>void} */ by)=>{ const now=read(); by(now); writeFileSync(file,JSON.stringify(now)); };
 const env={...process.env,PATH:`${bin}:${process.env.PATH}`,WORLD:file,ROOT:resolve('.'),CUT_PID:join(root,'pid'),GTMWORKS_SWITCH_PROBE_TRIES:'1',GTMWORKS_SWITCH_TIMERS_WAIT:'2',GTMWORKS_SWITCH_KEEP:'0',GTMWORKS_SWITCH_EMPTY:'0'};
 const sh=(/** @type {string[]} */ args,extra={})=>spawnSync('/bin/sh',args,{cwd:dir,env:{...env,...extra},encoding:'utf8'});
 const step=(/** @type {string} */ name,extra={},...rest)=>{ const done=sh([...(process.env.TRACE?['-x']:[]),at('.gtmworks-switch/pages-switch.sh'),name,...rest],extra); if(process.env.TRACE&&done.status) console.error(done.stderr.split('\n').slice(-25).join('\n')); return done; };
 /** What the installer runs once the release's files are placed: the switch beside the pages that serve. */
 const beside=(extra={})=>sh(['-c',`echo $$ > "$CUT_PID"; set -eu; compose() { docker compose -f docker-compose.install.yml "$@"; }; . ./.gtmworks-switch/pages-switch.sh; sw_side_by_side || exit $?; echo 'app@two' > .install-release`,'install.sh','update'],extra);
 const phase=()=>/^phase=(.*)$/m.exec(existsSync(at('.gtmworks-switch/state'))?readFileSync(at('.gtmworks-switch/state'),'utf8').split('\n').findLast(line=>line.startsWith('phase='))??'':'')?.[1]??null;
 return {at,read,change,step,beside,phase,command:(/** @type {string} */ name,/** @type {string} */ body)=>writeFileSync(join(bin,name),`#!/bin/sh\n${body}\n`,{mode:0o755}),
  begin:()=>{ const begun=step('begin',{},'app@two','100'); assert.equal(begun.status,0,begun.stderr); put('two',board); rmSync(at('supabase/migrations/one.sql')); writeFileSync(at('supabase/migrations/one.sql'),''); rmSync(at('.install-release')); },
  running:()=>read().containers.filter((/** @type {any} */ one)=>one.state==='running').map((/** @type {any} */ one)=>one.name).sort(),
  one:(/** @type {string} */ name)=>read().containers.find((/** @type {any} */ found)=>found.name===name),
  release:()=>['install.sh','gtmworks.sh','.install-release','lib/of.mjs','.engines/.release'].map(name=>{ try { return readFileSync(at(name),'utf8').trim().replace(/^.*@/,''); } catch { return null; } }),
  migrations:()=>readdirSync(at('supabase/migrations')),
  file:(/** @type {string} */ name)=>readFileSync(at(name),'utf8')};
}
const settled=(/** @type {ReturnType<typeof install>} */ m,why='')=>{
 assert.deepEqual(m.running(),[...old].sort((a,b)=>a.localeCompare(b)).map(name=>name.replace('worker-1',m.running().find((/** @type {string} */ one)=>one.includes('worker'))?.slice(-8)??'')),why);
 assert.deepEqual([m.one(old[0]).phase,m.one(old[1]).timers],['holder','held'],why);
 assert.equal(m.read().containers.find((/** @type {any} */ one)=>one.service==='worker').image,'app@one',why);
 assert.deepEqual(m.release(),['one','one','one','one','one'],why); assert.deepEqual(m.migrations(),['one.sql'],why);
 assert.equal(m.read().route,base,why); assert.equal(m.file('scripts/install-nginx.conf'),base,why);
 assert.equal(m.phase(),null,why); assert.deepEqual(m.read().broken,[],why);
};

test('the new version starts with no visitor, takes over, and only then gets the visitors, the worker and the timers, one owner at a time',t=>{
 const m=install(t); m.begin();
 const done=m.beside(); assert.equal(done.status,0,done.stderr+done.stdout+m.read().log.slice(-4).join('\n'));
 assert.equal(m.phase(),'switched'); assert.deepEqual(m.read().broken,[]); assert.equal(m.read().sessions,0,'the session each check opened is gone');
 assert.deepEqual([m.one(old[0]).phase,m.one(next[0]).phase,m.one(old[1]).timers,m.one(next[1]).timers],['follower','holder','standby','held']);
 // Each app reaches the Plan board of its own version, and the new one knows who holds before it does.
 assert.equal(m.one(old[0]).board,`http://${old[1]}:8080`);
 assert.equal(m.one(next[0]).place,`role=page\nholder=http://${old[0]}:3000\nplan-board=http://${next[1]}:8080\n`);
 const {log,routes}=m.read(); const when=(/** @type {string} */ what)=>{ const at=log.findIndex((/** @type {string} */ line)=>line.includes(what)); assert.ok(at>=0,what); return at; };
 // While the new one is private every request names the old container; then both, the new one first.
 assert.equal(routes.length,2); assert.ok(!routes[0].includes(next[0])&&routes[0].includes(`${old[0]}:3000`));
 assert.match(routes[1],new RegExp(`upstream pages_serving [^\\n]*${next[0]}:3000 resolve max_fails[^\\n]*${old[0]}:3000 resolve backup`));
 const reloads=log.flatMap((/** @type {string} */ line,/** @type {number} */ at)=>line.includes('-s reload')?[at]:[]);
 const order=[reloads[0],when('up --no-start'),when('check {"origin":"http://127.0.0.1:3000'),when('"ask":"take"'),reloads[1],when('check {"origin":"http://gateway:8080'),when('the old worker ended'),when(`kill -s USR2 ${old[1]}`),when(`kill -s USR2 ${next[1]}`)];
 assert.deepEqual(order,[...order].sort((a,b)=>a-b));
});

test('a check whose session is spent while it is tried again signs in anew and passes, and every session it opened is gone',t=>{
 const m=install(t,{world:{spent:{at:'http://gateway:8080',cookie:'cookie-1'},refused:2}}); m.begin();
 // A slow machine: each second waited between two tries is a hundred by its clock.
 const clock=m.at('clock'); writeFileSync(clock,String(Math.floor(Date.now()/1000)));
 m.command('sleep',`echo $(( $(cat "${clock}") + 100 )) > "${clock}"`); m.command('date',`cat "${clock}"`);
 const done=m.beside({GTMWORKS_SWITCH_PROBE_TRIES:'5'}); assert.equal(done.status,0,done.stderr);
 assert.equal(m.phase(),'switched'); assert.deepEqual([m.read().opened,m.read().sessions],[3,0],'a sign-in that fails once is a try that failed, not the check');
 const asked=m.read().log.filter((/** @type {string} */ line)=>line.includes('check {"origin":"http://gateway:8080'));
 assert.equal(asked.length,3,'a session still fresh is used again, one that is not is replaced before the next try');
});

test('a version that fails before it serves is gone, and nothing has changed for anyone, whatever failed',t=>{
 for(const [why,world,extra] of /** @type {[string,object,object][]} */([
  ['the page of a signed-in person',{},{FAIL:'check {"origin":"http://127.0.0.1'}],['the app does not start',{},{FAIL:`start ${next[0]}`}],['the Plan board does not start',{},{FAIL:`start ${next[1]}`}],
  ['the app cannot be made',{},{FAIL:'--scale web=2'}],['the gateway refuses the route',{},{FAIL:'nginx -t'}]])) {
  const m=install(t,{world}); m.begin();
  assert.notEqual(m.beside(extra).status,0,why);
  assert.ok(m.read().routes.every((/** @type {string} */ route)=>!route.includes(next[0])),`${why}: no visitor was ever sent there`);
  assert.equal(m.one(old[0]).phase,'holder',why);
  const back=m.step('undo'); assert.equal(back.status,0,`${why}: ${back.stderr}`); settled(m,why);
  assert.ok(!m.read().log.some((/** @type {string} */ line)=>line.includes('the old worker ended')),`${why}: the worker never stopped`);
 }
 // A long write that never lets go is a wait, not a failure.
 const m=install(t,{world:{busy:true}}); m.begin(); assert.equal(m.beside().status,86); m.step('undo'); settled(m,'busy');
});

test('a build is known by one name in a build\'s own letters, and what a container says otherwise is written nowhere',t=>{
 for(const said of ['gone\nold_web=other','g one','g"one','']) {
  const m=install(t); m.change(world=>{ world.containers[0].build=said; });
  const begun=m.step('begin',{},'app@two','100');
  assert.equal(begun.status,1,said); assert.match(begun.stderr,/The build that runs could not be read/); assert.equal(m.phase(),null,said);
  const later=install(t); later.begin(); later.change(world=>{ world.newBuild=said; });
  assert.notEqual(later.beside().status,0,said); assert.ok(!later.file('.gtmworks-switch/state').includes('new_build='),said);
  assert.equal(later.step('undo').status,0,said); settled(later,said);
 }
 // Every build the script reads passes the one check: nothing else asks a container for it.
 assert.equal(readFileSync('scripts/pages-switch.sh','utf8').match(/"\$sw_helper" build/g)?.length,1);
});

test('a run cut off at any command is undone by the next one, with one worker, one holder and one owner of the timers all along',t=>{
 // Killed just before each command that changes who does what.
 for(const cut of ['-s reload','--scale plan-board=2',`start ${next[1]}`,'--scale web=2',`start ${next[0]}`,'"ask":"take"','check {"origin":"http://gateway','up -d',`USR2 ${old[1]}`,`USR2 ${next[1]}`]) {
  const m=install(t); m.begin();
  assert.notEqual(m.beside({CUT:cut}).status,0,cut);
  assert.notEqual(m.phase(),'switched',cut);
  m.change(world=>{ for(const one of world.containers) one.open=0; });
  const undone=m.step('tick'); assert.equal(undone.status,3,`${cut}: ${undone.stderr}`); settled(m,cut);
 }
 // And one cut off after the last step, before the installer had recorded the release; and an undoing that is itself cut off.
 const m=install(t); m.begin(); m.beside(); rmSync(m.at('.install-release')); m.change(world=>{ world.log=[]; });
 for(const cut of ['-s reload','up -d']) { assert.equal(m.step('tick',{FAIL:cut}).status,1,cut); assert.equal(m.phase(),'undoing',cut); }
 // An app that will not hand back is stopped, and the one before takes back by itself.
 assert.equal(m.step('tick',{FAIL:'"ask":"take"'}).status,3); settled(m,'undone twice over');
});

test('a fault after the switch moves the visitors back at once and keeps the version they had pages of until they close them',t=>{
 for(const [fault,by] of /** @type {[string,(one:any)=>void][]} */([['it died',one=>{ one.state='exited'; one.phase=null; }],['it hangs',one=>{ one.hung=true; }],['it started again and holds nothing',one=>{ one.phase='page'; }]])) {
  const m=install(t); m.begin(); m.beside(); assert.equal(m.step('commit',{},'50').status,0);
  assert.match(m.file('.gtmworks-switches'),/^app@two built=50 seen=100 began=\d+ live=\d+$/m);
  m.change(world=>{ const one=world.containers.find((/** @type {any} */ found)=>found.name===next[0]); one.open=2; by(one); if(one.phase!=='holder'&&!one.hung) world.containers.find((/** @type {any} */ found)=>found.name===old[0]).phase='holder'; });
  const back=m.step('watch',{},'0'); assert.equal(back.status,3,`${fault}: ${back.stderr}`);
  assert.match(back.stderr,/stopped answering: the visitors go back to the version before/);
  assert.deepEqual([m.one(old[0]).phase,m.one(old[1]).timers],['holder','held'],fault); assert.deepEqual(m.read().broken,[],fault);
  assert.deepEqual(m.release(),['one','one','one','one','one'],fault);
  assert.ok(!m.read().log.some((/** @type {string} */ line)=>/restore|drop /.test(line)),'the database is left as it is');
  if(fault==='it started again and holds nothing') {
   assert.equal(m.phase(),'undone'); assert.match(m.read().route,new RegExp(`upstream pages_serving [^\\n]*${old[0]}:3000 resolve max_fails`));
   m.step('tick'); assert.equal(m.phase(),'undone','two pages of it are still open');
   m.change(world=>{ world.containers.find((/** @type {any} */ found)=>found.name===next[0]).open=0; }); assert.equal(m.step('tick').status,0);
  }
  settled(m,fault);
 }
});

test('a fault is judged as the switch\'s only in its first minutes, and never as the server itself starts again',t=>{
 const hang=(/** @type {ReturnType<typeof install>} */ m)=>m.change(world=>{ world.containers.find((/** @type {any} */ found)=>found.name===next[0]).hung=true; });
 const late=install(t); late.begin(); late.beside(); late.step('commit'); hang(late);
 assert.equal(late.step('tick',{GTMWORKS_SWITCH_KEEP:'0'}).status,0); assert.equal(late.phase(),'kept','days later it is no reason to go back');
 const started=install(t); started.begin(); started.beside(); started.step('commit'); hang(started);
 started.change(world=>{ world.started=new Date().toISOString(); });
 assert.equal(started.step('tick',{GTMWORKS_SWITCH_KEEP:'600'}).status,0); assert.equal(started.phase(),'kept','the server started again a moment ago');
 started.change(world=>{ delete world.started; });
 assert.equal(started.step('tick',{GTMWORKS_SWITCH_KEEP:'600'}).status,3); settled(started,'the same fault, with the server long up');
});

test('a Plan board that is not well keeps nobody on a version at fault',t=>{
 const m=install(t); m.begin(); m.beside(); m.step('commit');
 m.change(world=>{ world.containers.find((/** @type {any} */ found)=>found.name===next[0]).hung=true; });
 assert.equal(m.step('watch',{FAIL:`kill -s USR2 ${old[1]}`},'0').status,3);
 assert.equal(m.one(old[0]).phase,'holder'); assert.equal(m.read().route,base); assert.deepEqual(m.read().broken,[]);
});

test('the version before goes only once nobody is connected to it, and is kept for a while whoever is; then the new one is the install\'s as Compose made it',t=>{
 const m=install(t); m.begin(); m.beside(); m.step('commit');
 for(const [why,by,extra] of /** @type {[string,(one:any)=>void,object][]} */([['three tabs are open',()=>{},{}],['how many cannot be read',one=>{ one.unread=true; },{}],['nobody, but it is the way back for ten minutes',one=>{ one.unread=false; one.open=0; },{GTMWORKS_SWITCH_KEEP:'600'}],['nobody, but only since a moment ago',()=>{},{GTMWORKS_SWITCH_EMPTY:'120'}]])) {
  m.change(world=>by(world.containers.find((/** @type {any} */ found)=>found.name===old[0])));
  assert.equal(m.step('tick',extra).status,0); assert.equal(m.phase(),'kept',why); assert.ok(m.one(old[0])&&m.one(old[1]),why);
 }
 // Cut off while it is removed, the next run goes on.
 m.step('tick',{FAIL:`rm -f ${old[1]}`}); assert.equal(m.phase(),'retiring');
 assert.equal(m.step('tick').status,0); assert.equal(m.phase(),null);
 assert.deepEqual(m.running(),[next[1],next[0],m.running().find((/** @type {string} */ one)=>one.includes('worker'))].sort()); assert.equal(m.read().route,base);
 assert.equal(m.one(next[0]).board,undefined); assert.deepEqual(m.read().broken,[]); assert.equal(existsSync(m.at('.gtmworks-switch/previous')),false);
});

test('its open pages are told of the new version once it cannot go back by itself, and it goes on the run after they loaded themselves',t=>{
 const m=install(t); m.begin(); m.beside(); m.step('commit');
 const of=(/** @type {string} */ name,/** @type {(one:any)=>void} */ by)=>m.change(world=>by(world.containers.find((/** @type {any} */ found)=>found.name===name)));
 const told=()=>[old[0],next[0]].map(name=>m.one(name).serves);
 of(old[0],one=>{ one.quiet=true; });
 for(let minute=0;minute<3;minute++) assert.equal(m.step('tick',{GTMWORKS_SWITCH_KEEP:'600'}).status,0);
 assert.deepEqual([told(),m.one(old[0]).open,m.phase()],[[undefined,undefined],3,'kept'],'the ten minutes in which the pages may go back');
 // One that does not answer just now is no version to send a page to.
 of(next[0],one=>{ one.hung=true; }); m.step('tick'); assert.deepEqual([told(),m.phase()],[[undefined,undefined],'kept']);
 of(next[0],one=>{ one.hung=false; });
 // Both are told: the one before for its own pages, the one that serves for a page of neither.
 assert.equal(m.step('tick',{GTMWORKS_SWITCH_EMPTY:'120'}).status,0); assert.deepEqual(told(),['gapptwo','gapptwo']);
 assert.equal(m.phase(),'kept','nobody, but only since a moment ago');
 const state=m.at('.gtmworks-switch/state'); writeFileSync(state,readFileSync(state,'utf8').replace(/^empty=(\d+)$/m,(_,at)=>`empty=${Number(at)-121}`));
 assert.equal(m.step('tick',{GTMWORKS_SWITCH_EMPTY:'120'}).status,0); assert.equal(m.phase(),null); assert.equal(m.one(old[0]),undefined);
});

test('after the pages went back those of the version taken back are told the one before, which alone serves, and a version of an older release that knows no such word changes nothing',t=>{
 const m=install(t); m.begin(); m.beside(); m.step('commit');
 const of=(/** @type {string} */ name,/** @type {(one:any)=>void} */ by)=>m.change(world=>by(world.containers.find((/** @type {any} */ found)=>found.name===name)));
 of(next[0],one=>{ one.open=2; });
 assert.equal(m.step('back').status,0); assert.equal(m.phase(),'undone'); assert.equal(m.one(next[0]).serves,undefined);
 // One that does not answer just now is no version to send a page to.
 of(old[0],one=>{ one.hung=true; }); m.step('tick'); assert.equal(m.one(next[0]).serves,undefined);
 of(old[0],one=>{ one.hung=false; });
 // Never told the build that was taken back: a page of the serving build is left alone by its own process (lib/page-open.mjs).
 assert.equal(m.step('tick').status,0); assert.deepEqual([m.one(old[0]).serves,m.one(next[0]).serves,m.phase()],['gappone','gappone','undone']);
 assert.ok(!m.read().log.some((/** @type {string} */ line)=>line.includes('"ask":"serves","build":"gapptwo"')));
 // Its pages load themselves, and it goes.
 of(next[0],one=>{ one.quiet=true; }); assert.equal(m.step('tick').status,0); settled(m,'its pages loaded themselves');
 for(const word of ['"ask":"serves"','"ask":"routed"']) {
  const older=install(t); older.begin(); assert.equal(older.beside({FAIL:word}).status,0,word); older.step('commit');
  assert.equal(older.step('tick',{FAIL:word}).status,0,word); assert.equal(older.phase(),'kept',word);
  assert.equal(older.step('back',{FAIL:word}).status,0,word); assert.equal(older.step('tick',{FAIL:word}).status,0,word);
 }
});

test('the live reads opened again on the version that gave, before the route, hold it no longer than its pages: both ways it is told once the route is written, and at each look',t=>{
 const m=install(t,{world:{rejoin:2}}); m.begin();
 const at=(/** @type {string} */ what,/** @type {string} */ name='')=>m.read().log.findLastIndex((/** @type {string} */ line)=>line.includes(what)&&line.includes(name));
 const change=(/** @type {string} */ name,/** @type {(one:any)=>void} */ by)=>m.change(world=>by(world.containers.find((/** @type {any} */ found)=>found.name===name)));
 assert.equal(m.beside().status,0); m.step('commit');
 assert.ok(at('"ask":"take"')<at('-s reload')&&at('-s reload')<at('"ask":"routed"',old[0]),'forward: after the route');
 assert.deepEqual([m.one(old[0]).open,m.one(next[0]).open],[3,0],'its own three pages and nothing passed on');
 // What an old worker of the gateway sent there since goes at the next look, in the first ten minutes too.
 change(old[0],one=>{ one.passed=1; one.open+=1; }); m.step('tick',{GTMWORKS_SWITCH_KEEP:'600'}); assert.deepEqual([m.one(old[0]).open,m.phase()],[3,'kept']);
 assert.ok(at('"ask":"routed"',next[0])<0,'never said to the one that serves');
 m.change(world=>{ world.log=[]; });
 assert.equal(m.step('back').status,0);
 const routed=m.read().log.findIndex((/** @type {string} */ line)=>line.includes('-s reload'));
 assert.ok(at('"ask":"take"')<routed&&routed<at('"ask":"routed"',next[0]),'back: after the route');
 // Nobody has a page of it and nothing else keeps it, so it went.
 settled(m,'gone back');
});

test('moments written while the server\'s clock was ahead keep the version before for no longer than any other',t=>{
 const m=install(t); m.begin(); m.beside(); m.step('commit');
 m.change(world=>{ for(const one of world.containers) one.open=0; });
 const state=m.at('.gtmworks-switch/state'), ahead=Math.floor(Date.now()/1000)+86400*365;
 writeFileSync(state,readFileSync(state,'utf8').replace(/^live=.*$/m,`live=${ahead}`)+`empty=${ahead}\n`);
 assert.equal(m.step('tick',{GTMWORKS_SWITCH_KEEP:'600',GTMWORKS_SWITCH_EMPTY:'120'}).status,0); assert.equal(m.phase(),'kept','nobody was seen on it for two minutes yet');
 writeFileSync(state,readFileSync(state,'utf8').replace(/^empty=(\d+)$/m,(_,at)=>`empty=${Number(at)-121}`));
 assert.equal(m.step('tick',{GTMWORKS_SWITCH_KEEP:'600',GTMWORKS_SWITCH_EMPTY:'120'}).status,0); assert.equal(m.phase(),null);
});

test('once a Company\'s Agents took the new version nothing goes back by itself, and a Plan board the release did not change stays the one it is',t=>{
 const m=install(t,{board:'one'}); m.begin(); m.beside(); m.step('commit');
 assert.deepEqual(m.read().containers.filter((/** @type {any} */ one)=>one.service==='plan-board').map((/** @type {any} */ one)=>[one.name,one.timers]),[[old[1],'held']]);
 writeFileSync(m.at('.engines/first/.env'),'ENGINE_PLUGIN_REVISION=bbbbbbbbbbbb\n');
 m.change(world=>{ world.containers.find((/** @type {any} */ found)=>found.name===next[0]).hung=true; });
 const kept=m.step('watch',{},'0'); assert.equal(kept.status,0); assert.match(kept.stderr,/does not take back by itself any more/); assert.equal(m.phase(),'kept');
 const word=m.step('back'); assert.equal(word.status,1); assert.match(word.stderr,/not proven with them/); assert.equal(m.phase(),'kept');
 // Started again by Docker, it holds nothing while the version before stands in: it takes over once more.
 m.change(world=>{ for(const one of world.containers) { one.hung=false; one.open=0; if(one.name===next[0]) one.phase='page'; if(one.name===old[0]) one.phase='holder'; } });
 assert.equal(m.step('watch',{},'0').status,0); assert.deepEqual([m.one(next[0]).phase,m.one(old[0]).phase,m.phase()],['holder','follower','kept']);
 assert.equal(m.step('tick').status,0); assert.ok(m.one(old[1]),'the one Plan board stays');
});

test('the rules are worth something: a second worker, a second owner of the timers and a second holder are each seen',t=>{
 for(const [rule,by] of /** @type {[string,(world:any)=>void][]} */([['workers',world=>world.containers.push({name:'w-9',service:'worker',image:'app@two',state:'running'})],['timers',world=>world.containers.push({name:'b-9',service:'plan-board',image:'b',state:'running',timers:'held'})],
  ['holders',world=>world.containers.push({name:'x-9',service:'web',image:'x',state:'running',phase:'holder'})]])) {
  const m=install(t); m.change(by); m.step('begin',{},'app@two','1');
  assert.ok(m.read().broken.some((/** @type {string} */ line)=>line.startsWith(`2 ${rule}`)),rule);
 }
});
