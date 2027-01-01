// Docker as scripts/pages-switch.sh asks it, for tests/pages-switch.test.mjs (#4495): the install's containers in one JSON
// file ($WORLD), each with its image, state and what it is (a web process's phase, a Plan board's timers), as the real ones
// answer. After every command the three rules are looked at, one worker, one owner of the timers and one holder, and a
// broken one is written down. FAIL names one command by a part of it that fails, CUT one the run is killed at, before it does
// anything. The gateway's file is made by the real scripts/pages-switch.mjs.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file=process.env.WORLD??''; const world=JSON.parse(readFileSync(file,'utf8'));
const args=process.argv.slice(2), line=args.join(' ');
const save=()=>writeFileSync(file,JSON.stringify(world));
const all=/** @type {any[]} */(world.containers);
const named=(/** @type {string} */ name)=>all.find(one=>one.name===name);
const runs=(/** @type {any} */ one)=>one?.state==='running';
function end(code=0,out='') {
 for(const [rule,count] of Object.entries({workers:all.filter(one=>one.service==='worker'&&runs(one)).length,timers:all.filter(one=>one.timers==='held'&&runs(one)).length,holders:all.filter(one=>one.phase==='holder'&&runs(one)).length}))
  if(count>1) world.broken.push(`${count} ${rule} after ${line.slice(0,120)}`);
 save(); if(out) process.stdout.write(`${out}\n`); process.exit(code);
}
world.log.push(line);
if(process.env.CUT&&line.includes(process.env.CUT)) { save(); process.kill(Number(readFileSync(process.env.CUT_PID??'','utf8')),'SIGKILL'); process.exit(137); }
if(process.env.FAIL&&line.includes(process.env.FAIL)) end(1);

const files=()=>readFileSync('docker-compose.install.yml','utf8');
const imageOf=(/** @type {string} */ service)=>new RegExp(`^  ${service}:\\n    image: (.*)$`,'m').exec(files())?.[1]??'';
const hashOf=(/** @type {string} */ service)=>`hash-${imageOf(service)}`;
const make=(/** @type {string} */ service)=>{
 const number=1+Math.max(0,...all.filter(one=>one.service===service).map(one=>Number(one.name.split('-').at(-1))));
 const made={name:`gtmworks-install-${service}-${number}`,service,image:imageOf(service),state:'created',open:0,...(service==='web'&&world.newBuild!==undefined?{build:world.newBuild}:{})}; all.push(made); return made;
};
/** A container that starts takes up its place: the file put in it, or its settings'. */
const start=(/** @type {any} */ one)=>{
 one.state='running';
 if(one.service==='web') { const role=/^role=(.*)$/m.exec(one.place??'')?.[1]??'owner'; one.phase=role==='page'?'page':'holder'; }
 if(one.service==='plan-board') look(one);
};
const look=(/** @type {any} */ one)=>{ const standby=/^timers=standby$/m.test(one.place??''); one.timers=standby?'standby':all.some(other=>other!==one&&other.timers==='held'&&runs(other))?'waiting':'held'; };
/** One that goes: a web process that gave takes back once the one that took is gone, a Plan board that waits gets the timers. */
const stop=(/** @type {any} */ one)=>{ one.state='exited'; const follower=all.find(other=>other.phase==='follower'&&runs(other)); if(one.phase==='holder'&&follower) follower.phase='holder'; one.phase=null;
 one.timers=null; const waiting=all.find(other=>other.timers==='waiting'&&runs(other)); if(waiting) look(waiting); };
const goes=(/** @type {any} */ one)=>{ if(runs(one)) stop(one); all.splice(all.indexOf(one),1); };

const compose=args[0]==='compose'?args.slice(args.lastIndexOf('-f')+2):null;
if(compose) {
 const said=compose.join(' ');
 if(said.startsWith('exec -T gateway nginx -t')) end(readFileSync('scripts/install-nginx.conf','utf8').includes('server')?0:1);
 if(said.startsWith('exec -T gateway nginx -s reload')) { world.route=readFileSync('scripts/install-nginx.conf','utf8'); world.routes.push(world.route); end(); }
 if(said.startsWith('exec -T gateway wget')) { const at=/server (\S+):3000 resolve max_fails/.exec(world.route)?.[1]??/set \$web (\S+):3000/.exec(world.route)?.[1]; end(runs(named(at==='web'?all.find(one=>one.service==='web'&&runs(one))?.name??'':at??''))?0:1); }
 if(said.startsWith('exec -T db')) { const sql=readFileSync(0,'utf8'); if(sql.startsWith('insert into auth.sessions')) { world.sessions=(world.sessions??0)+1; world.opened=(world.opened??0)+1; end(0,'p1 acme true c1'); } if(sql.startsWith('delete from auth.sessions')) world.sessions--; end(); }
 if(said.startsWith('--profile addons config --hash')) end(0,`plan-board ${hashOf('plan-board')}`);
 if(said.startsWith('up --no-start')) { make(compose.at(-1)??''); end(); }
 if(said.startsWith('up -d')&&said.endsWith('worker')) {
  const now=all.find(one=>one.service==='worker'); if(now&&runs(now)&&now.image===imageOf('worker')) end();
  // Compose stops the one that runs before it starts its own.
  if(now) { goes(now); world.log.push('the old worker ended'); }
  start(make('worker')); end();
 }
 end(9);
}
const last=args.at(-1)??'';
if(args[0]==='ps') { const service=/compose\.service=(\S+)/.exec(line)?.[1]; end(0,all.filter(one=>one.service===service&&(!line.includes('status=running')||runs(one))).map(one=>one.name).join('\n')); }
if(args[0]==='inspect') {
 const one=named(last); if(!one) end(1);
 const format=args[2];
 if(format.includes('StartedAt')) end(0,world.started??'2026-01-01T00:00:00Z');
 if(format.includes('config-hash')) end(0,`hash-${one.image}`);
 if(format.includes('Health')) end(0,`${one.state} ${runs(one)&&!one.sick?'healthy':'starting'}`);
 if(format.includes('State.Status')) end(0,one.state);
 end(0,format.includes('Config.Image')?one.image:one.name);
}
if(args[0]==='cp') { const [to]=args[2].split(':'); const one=named(to); if(!one) end(1); one.place=readFileSync(args[1],'utf8'); end(); }
if(['start','restart'].includes(args[0])) { const one=named(last); if(!one) end(1); if(args[0]==='restart') stop(one); start(one); end(); }
if(args[0]==='stop') { const one=named(last); if(one&&runs(one)) stop(one); end(); }
if(args[0]==='rm') { const one=named(last); if(one) goes(one); end(); }
if(args[0]==='kill') { const one=named(last); if(!one||!runs(one)) end(1); if(args[1]==='-s') look(one); else stop(one); end(); }
// `refused` is the number of the one session whose cookie could not be made.
if(args[0]==='run'&&line.includes(' session ')) end(world.refused===world.opened?1:0,`cookie-${world.opened}`);
if(args[0]==='run') { const made=spawnSync(process.execPath,[`${process.env.ROOT}/scripts/pages-switch.mjs`,'route',last],{input:readFileSync(0),encoding:'utf8'}); process.stdout.write(made.stdout); process.exitCode=made.status??1; save(); process.exit(); }
if(args[0]==='exec') {
 const web=all.find(one=>args.includes(one.name)); if(!runs(web)) end(1);
 if(last.endsWith('.now')) end(0,web.timers);
 if(last==='build') end(0,web.build??`g${web.image.replace(/\W/g,'')}`);
 if(last==='open') end(web.unread?1:0,String(web.open));
 // `spent` names a session the app no longer reads, at the address that is asked with it.
 if(line.includes(' check ')) { const cookie=readFileSync(0,'utf8'); end(...(world.spent&&line.includes(world.spent.at)&&cookie===world.spent.cookie?/** @type {[number,string]} */([1,'company-page answered 500']):/** @type {[number]} */([0]))); }
 if(line.includes('PLAN_BOARD_BUILD')) end(0,'0.4.0');
 const asked=JSON.parse(last); const other=named(String(asked.from??'').replace(/^http:\/\/|:3000$/g,''));
 if(web.hung) end(1);
 if(asked.ask==='state') end(0,JSON.stringify({phase:web.phase}));
 if(asked.ask==='place') { web.board=asked.planBoard; end(0,'{}'); }
 // Told what serves, a web process has its open pages load themselves (lib/page-open.mjs): `quiet` says they are at a quiet moment.
 if(asked.ask==='serves') { web.serves=asked.build; if(web.quiet&&web.phase!=='holder') web.open=0; end(0,'{}'); }
 // Told that the route is written, one that passes live reads on ends them, and their pages open them elsewhere (lib/passed-on.mjs).
 if(asked.ask==='routed') { web.open-=web.passed??0; web.passed=0; end(0,'{}'); }
 if(asked.ask==='settled') { delete web.board; end(web.phase==='holder'?0:1,'{}'); }
 if(asked.ask==='take') {
  if(web.phase==='holder') end(0,'{"outcome":"holds"}');
  if(world.busy) end(0,'{"outcome":"busy"}');
  if(!runs(other)||other.hung||other.phase!=='holder') end(0,'{"outcome":"refused"}');
  // `rejoin`: how many live reads the takeover ended that are opened again on the same process, before the gateway's route.
  other.phase='follower'; web.phase='holder'; if(world.rejoin) { other.passed=world.rejoin; other.open+=world.rejoin; } end(0,'{"outcome":"took"}');
 }
}
if(args[0]==='logs') end();
console.error(`the stand-in for Docker has no answer: ${line}`); world.broken.push(`no answer: ${line}`); end(9);
