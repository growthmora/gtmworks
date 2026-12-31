import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
test('agent work glossary defines every agreed term', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 for(const term of ['Agent','Run','Kanban board','Task','Assignee','Attachment','Archived','Review','Business line','Routine','Skill','Connection','Inbox']) assert.ok(glossary.includes(`**${term}**:`),term);
});
// Spec #831 (#846): the board is the Engine's own Kanban board. Its terms say what was built, and the old board's leave:
// no Version, no Approval, no Handed to you and no Handover.
test('the glossary says what the Engine\'s board is and holds none of the old board\'s terms', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 for(const gone of ['Version','Approval','Handed to you','Handover']) assert.ok(!glossary.includes(`**${gone}**`),`${gone} has left the glossary`);
 // The old board's Project (a group of Cards) left with it; the word came back for a folder an Agent works in (#1497).
 assert.doesNotMatch(entry('Project'),/Card/);
 assert.match(entry('Project'),/folder of one Agent's own folder of the Work sandbox/);
 // ADR 0050 (vault decision 0152): the Card is now a Task on the Kanban board, which follows Hermes's rules: archived,
 // and deleted for good only by an Administrator or a Manager; given to an Agent only.
 assert.ok(!glossary.includes('**Card**'),'Card has left the glossary');
 assert.match(entry('Task'),/Hermes Kanban task/);
 assert.match(entry('Task'),/an Administrator or a Manager may also delete one for good/);
 assert.match(entry('Kanban board'),/exactly as Hermes draws it/);
 assert.match(entry('Business line'),/`tenant`/);
 assert.match(entry('Review'),/passes it/);
 assert.match(entry('Review'),/sends it back with a reason/);
 assert.match(entry('Archived'),/stops its open Run/);
 assert.match(entry('Assignee'),/at most one, never a person/);
});
// Spec #865 (#887): the main Agent makes an Agent with the Engine plugin's tool. Its entry says how, and the terms of the
// old way leave: no Agent request, no Request to open an Agent and no Change proposal.
test('the glossary says how the main Agent makes an Agent and holds none of the old way\'s terms', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 for(const gone of ['Agent request','Request to open an Agent','Change proposal']) assert.ok(!glossary.includes(`**${gone}**`),`${gone} has left the glossary`);
 assert.match(entry('Main Agent'),/one tool that gtmworks's plugin gives it inside the Company's Engine, which the Engine calls natively/);
 assert.match(entry('Main Agent'),/Anyone else who asks is refused/);
 assert.match(entry('Main Agent'),/nothing waits on anyone/);
});
// Spec #921 (#924): Channels leave the product. The glossary holds no Channel term, and no other term names a channel
// (a Card's marketing channel is another thing): a Run is a Conversation's or a Card's, and Archived is said of a Card
// or a Conversation.
test('the glossary holds no Channel, and no term names a channel', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 assert.ok(!glossary.includes('**Channel**'),'Channel has left the glossary');
 assert.doesNotMatch(glossary.replace(/marketing channels?/gi,''),/channel|قناة|قنوات/i,'a channel is named only as a marketing one');
 assert.match(entry('Run'),/a Task's work is a Run on that Task, and a Routine's is a Run too\./);
 assert.match(entry('Archived'),/Said of a Task \(the Engine's own archived status, which stops its open Run first, after one confirmation\) or a Conversation; archiving deletes neither\./);
});
// Spec #926 (#929): the rule record and the approval of a lesson are gone. The glossary holds no Lesson, and the
// Company's shared Skills carry the Company knowledge, not a lesson: what the whole team shares is written there.
test('the glossary holds no Lesson, and the Company\'s shared Skills name no lesson', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 assert.ok(!glossary.includes('**Lesson**'),'Lesson has left the glossary');
 assert.doesNotMatch(glossary,/\blessons?\b|team-lessons|درس/i,'no term names a lesson');
 assert.match(entry('Company\'s shared Skills'),/The Company knowledge is kept there/);
 assert.doesNotMatch(entry('Skill'),/team-lessons/);
});
// #1968: a Routine is an Engine cron job of its Agent's own profile; no occurrence makes a Task and nothing counts
// untouched ones. Vault decision 0152 (ADR 0050) names it Routine again, on the screens too, so that «مهمة» is only a Task.
test('the glossary says what a Routine does, under one word', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 assert.ok(!glossary.includes('**Recurring task**'),'the entry is under the word Routine');
 assert.match(entry('Routine'),/cron job of its Agent's own Engine profile/);
 assert.doesNotMatch(entry('Routine'),/ordinary card|untouched|alert/i);
 assert.doesNotMatch(glossary.replace(entry('Routine'),''),/Recurring tasks?|مهمة متكررة/,'every other entry says Routine');
});
// #2164: every screen says Routine, so no current message catalogue says Recurring task or «مهمة متكررة»; «مهمة» is only
// a Task. A released What's new entry keeps the name its release used, as the record.
test('no message catalogue says Recurring task or «مهمة متكررة»', () => {
 for (const file of readdirSync('lib/messages', { recursive: true }).filter(file => file.endsWith('.json'))) {
  const catalogue = JSON.parse(readFileSync(`lib/messages/${file}`, 'utf8'));
  for (const [key, value] of Object.entries(catalogue)) assert.doesNotMatch(String(value), /recurring|متكرر/i, `${file}: ${key}`);
 }
});
// #2007: a Plan card is «كارت» (GLOSSARY.md) and a Company board Card is «بطاقة», so a What's new entry may name the
// former while every other scanned file refuses it; «كروت» stays refused everywhere. The word alone cannot tell the two
// apart, so a wrong «كارت» inside an entry is caught by review only.
const refusesCardWord=(path,text)=>/كروت/.test(text)||(/كارت/.test(text)&&!path.startsWith('lib/whats-new/'));
test('UI source uses the glossary term for cards', () => {
 for(const directory of ['app','lib','components','src','worker','supabase/migrations'].filter(existsSync)) {
  for(const file of readdirSync(directory,{recursive:true}).filter(file=>/\.(?:[cm]?[jt]sx?|css|html|json|sql)$/.test(file))) {
   const path=`${directory}/${file}`;
   assert.ok(!refusesCardWord(path,readFileSync(path,'utf8')),path);
  }
 }
});
test('only a What\'s new entry may say «كارت» for a Plan card', () => {
 assert.equal(refusesCardWord('lib/whats-new/2007.json','{"ar":{"title":"كارت الخطة"}}'),false);
 for(const path of ['app/page.tsx','components/board.tsx','src/plan-board.ts','worker/board.mjs','supabase/migrations/20261209000000_board.sql','lib/plan-board/board.ts','lib/whats-new.json']) assert.equal(refusesCardWord(path,'كارت'),true,path);
 for(const path of ['lib/whats-new/2007.json','lib/whats-new/README.md','app/page.tsx','components/board.tsx','src/plan-board.ts','worker/board.mjs','supabase/migrations/20261209000000_board.sql','lib/plan-board/board.ts','lib/whats-new.json']) assert.equal(refusesCardWord(path,'كروت'),true,path);
});

test('card creation allows editing roles only', async () => {
 const {canCreateCard}=await import('../lib/card-permissions.mjs');
 for(const role of ['owner','manager','contributor']) assert.equal(canCreateCard({role}),true,role);
 for(const role of ['reviewer','viewer','unknown','',undefined]) assert.equal(canCreateCard({role}),false,role);
 // The removed Agency access (ADR 0012) grants nothing: only the Role decides.
 for(const role of ['viewer','unknown','',undefined]) assert.equal(canCreateCard(/** @type {any} */({role,agencyAccess:true})),false,role);
});

// A page fades in as the reference's view does (app/shell.css .app-content.view-enter, #135); the product's older page
// entrances (the work view's slide, the veil, view transitions) stay gone, as does a transition of every property.
test('app motion contains no broad transitions or the old page entrances', () => {
 for (const file of readdirSync('app', {recursive:true}).filter(file => /\.(?:css|tsx)$/.test(file))) {
  assert.doesNotMatch(readFileSync(`app/${file}`, 'utf8'), /transition\s*:\s*all\b|work-enter|work-in|view-transition|420ms|veil-out|card-close|modal-wrap\.closing/, file);
 }
});
// Spec #926 (#931): the Grants are gone. The four Roles keep their fixed meanings: no Grant term, and no Company changes
// what a Role may do.
test('the four roles are documented with fixed meanings, and no Grant', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 assert.ok(!/reviewer/i.test(glossary),'the reviewer Role is gone');
 assert.ok(glossary.includes('Administrator, Manager, Contributor, or Viewer'));
 assert.ok(!glossary.includes('**Grant**'),'Grant has left the glossary');
 assert.doesNotMatch(glossary,/\bgrants?\b|money figures|customer data|صلاحية منفصلة/i,'no term names a Grant');
 assert.doesNotMatch(glossary,/may change what every role/i,'no Company changes a Role\'s permissions');
});
test('schema prevents contributor and viewer approval', () => {
 const sql=readFileSync('supabase/migrations/20261104000000_foundation.sql','utf8');
 assert.match(sql,/role in \('contributor','viewer'\).*permission in \('approve','reject'\)/);
});
test('local Supabase enables TOTP enrollment and verification', () => {
 const config=readFileSync('supabase/config.toml','utf8');
 const section=config.split(/^\[auth\.mfa\.totp\][ \t]*$/m)[1]?.split(/^\[/m)[0];
 assert.ok(section, 'the TOTP configuration section exists');
 assert.match(section,/^enroll_enabled\s*=\s*true\s*$/m);
 assert.match(section,/^verify_enabled\s*=\s*true\s*$/m);
});

test('work dates use English month names and western digits, by the UTC day', async () => {
 const {workDate}=await import('../lib/work-date.mjs');
 assert.equal(workDate('2032-11-12T12:00:00Z'),'November 12, 2032');
 assert.equal(workDate('2032-11-12T00:00:00Z'),'November 12, 2032');
 assert.equal(workDate(null),'No date');
 assert.equal(workDate('not a date'),'No date');
});


test('authenticated secret encryption', async () => {
 const {encryptSecret,decryptSecret}=await import('../lib/agent-crypto.mjs');
 const key=Buffer.alloc(32,7).toString('base64'); const encrypted=encryptSecret('webhook-secret',key);
 assert.notEqual(encrypted,'webhook-secret'); assert.equal(decryptSecret(encrypted,key),'webhook-secret');
 assert.throws(()=>decryptSecret(encrypted,Buffer.alloc(32,8).toString('base64')));
});
test('idempotency fingerprints distinguish method, path, and body', async () => {
 const {fingerprint}=await import('../lib/agent-crypto.mjs');
 const original=fingerprint('POST','cards','{}'); assert.equal(original,fingerprint('POST','cards','{}'));
 for(const other of [fingerprint('PATCH','cards','{}'),fingerprint('POST','cards/1','{}'),fingerprint('POST','cards','{"a":1}')]) assert.notEqual(original,other);
});

test('agent dates use western digits and UTC independent of the host time zone', async () => {
 const {agentDate}=await import('../lib/agent-date.mjs');
 const date=agentDate('2032-11-12T23:15:00Z');
 assert.match(date,/12/); assert.match(date,/2032/); assert.match(date,/11:15/); assert.doesNotMatch(date,/[٠-٩]/);
 assert.equal(agentDate('invalid'),'—');
});

test('production settings report missing names and reject unsafe values', async () => {
 const {checkSettings,LOCAL_ANON_KEY}=await import('../lib/settings.mjs');
 const env={NODE_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'http://localhost:24321',NEXT_PUBLIC_SUPABASE_ANON_KEY:'public-test-key',SUPABASE_SERVICE_ROLE_KEY:'test-service',WEBHOOK_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64'),APP_ORIGIN:'https://example.test'};
 assert.doesNotThrow(()=>checkSettings(env));
 assert.throws(()=>checkSettings({...env,WEBHOOK_ENCRYPTION_KEY:'',SUPABASE_SERVICE_ROLE_KEY:''}),/SUPABASE_SERVICE_ROLE_KEY.*WEBHOOK_ENCRYPTION_KEY/);
 assert.throws(()=>checkSettings({...env,NEXT_PUBLIC_SUPABASE_ANON_KEY:LOCAL_ANON_KEY}),/NEXT_PUBLIC_SUPABASE_ANON_KEY.*fallback/);
 assert.throws(()=>checkSettings({...env,APP_ORIGIN:'http://example.test'}),/APP_ORIGIN.*https/);
 assert.throws(()=>checkSettings({...env,WEBHOOK_ENCRYPTION_KEY:'bad'}),/WEBHOOK_ENCRYPTION_KEY/);
});

test('health probes the database anonymously and reports success or failure without secrets', async () => {
 const {health}=await import('../lib/health.mjs');
 let observed;
 const good=await health('https://db.example.test','anon-test',async (url,options)=>{observed={url,options}; return {ok:true};});
 assert.deepEqual(good,{ok:true,version:JSON.parse(readFileSync('package.json','utf8')).version,db:true});
 assert.equal(observed.url,'https://db.example.test/rest/v1/companies?select=id&limit=1');
 assert.equal(observed.options.headers.Authorization,'Bearer anon-test');
 for(const probe of [async()=>({ok:false}),async()=>{throw new Error('sensitive details')}]) {
  const bad=await health('https://db.example.test','anon-test',probe);
  assert.deepEqual(bad,{ok:false,version:good.version,db:false});
 }
});

test('health response maps an unreachable database to HTTP 503', async () => {
 const {healthResponse}=await import('../lib/health.mjs');
 const response=await healthResponse('https://db.example.test','anon-test',async()=>{throw new Error('private connection details')});
 assert.equal(response.status,503);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),{ok:false,version:JSON.parse(readFileSync('package.json','utf8')).version,db:false});
});

test('production worker exits with all missing setting names', async () => {
 const {spawnSync}=await import('node:child_process');
 const result=spawnSync(process.execPath,['worker/index.mjs'],{env:{NODE_ENV:'production'},encoding:'utf8',timeout:10000});
 assert.notEqual(result.status,0);
 for(const name of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','WEBHOOK_ENCRYPTION_KEY','APP_ORIGIN']) assert.match(result.stderr,new RegExp(name));
 // The worker signs no token, so it never asks for the JWT secret (#446).
 assert.doesNotMatch(result.stderr,/SUPABASE_JWT_SECRET/);
});

test('every unavailable Home metric remains unavailable rather than zero', async()=>{
 const {metricValue}=await import('../lib/home-data.mjs');
 for(const source of [null,undefined]) {
  assert.equal(metricValue(source),'Unavailable');
  assert.notEqual(metricValue(source),'0');
 }
 assert.equal(metricValue(0),'0','a real measured zero remains zero');
});

test('Home counts a stopped or failed Card as stopped, from the board read (#1554)', async()=>{
 const {stoppedCount}=await import('../lib/board-columns.mjs');
 // A stubbed board read: only the two symbols "Stopped cards" names count, and none is a guessed zero.
 const read=[{symbol:{kind:'stopped'}},{symbol:{kind:'failed'}},{symbol:{kind:'scheduled'}},{symbol:{kind:'question'}},{symbol:{kind:'working'}},{symbol:{kind:'waits',count:1}},{symbol:{kind:'review'}},{symbol:null},{}];
 assert.equal(stoppedCount(read),2);
 assert.equal(stoppedCount([]),0);
});

test('catalogues reject empty messages', async()=>{
 const {catalogueProblems}=await import('../scripts/check-i18n.mjs');
 assert.deepEqual(catalogueProblems({hello:'Hello {0}'}),[]);
 assert.ok(catalogueProblems({hello:''}).length);
 assert.ok(catalogueProblems({hello:'  '}).length);
});
test('catalogues never name the Administrator Role by its old name, Owner (#902)', async()=>{
 const {catalogueProblems}=await import('../scripts/check-i18n.mjs');
 for(const en of [{a:'Ask the Owner'},{a:'The last owner stays'},{a:'Owners see it'},{a:'The OWNER'}]) assert.ok(catalogueProblems(en).length,JSON.stringify(en));
 assert.deepEqual(catalogueProblems({a:'Ask the install owner to run gtmworks company add --owner <email>. Install owner only. Run gtmworks install-owner --email <email>.'}),[],'the install owner, the install-owner command and a command flag stay');
});
test('UI literal guard parses JSX text, expressions and user-facing attributes', async()=>{
 const {literalProblems}=await import('../scripts/check-i18n.mjs');
 for(const source of ['<p>Hello</p>','<p>مرحبًا</p>','<p>{"Hello"}</p>','<p>{ok?"Yes":"No"}</p>','<p>{`Welcome ${name}`}</p>','<input placeholder="Email"/>','<img alt={ok?"One":"Two"}/>','<button aria-label={`Open ${name}`}/>','<p title={"Details"}/>']) assert.ok(literalProblems('app/example.tsx',source).length,source);
 assert.deepEqual(literalProblems('app/example.tsx','<p className="panel" dir="auto" title={title}>{t("hello",name)}{content}</p>'),[]);
});
test('the interface formats in English with Western digits, and the catalogues pass the guard', async()=>{
 const {i18n}=await import('../lib/i18n.mjs');
 const {workDate}=await import('../lib/work-date.mjs');
 const {agentDate}=await import('../lib/agent-date.mjs');
 const {checkI18n}=await import('../scripts/check-i18n.mjs');
 assert.deepEqual(checkI18n(),[]);
 assert.equal(i18n().locale,'en-US-u-nu-latn');
 assert.equal(workDate('2032-11-12T12:00:00Z'),'November 12, 2032');
 assert.equal(workDate(null),'No date');
 const {metricValue}=await import('../lib/home-data.mjs');
 assert.equal(metricValue(null),'Unavailable');
 assert.equal(metricValue(1234),'1,234');
 assert.equal(new Intl.NumberFormat(i18n().locale).format(1234),'1,234');
 assert.doesNotMatch(agentDate('2032-11-12T12:00:00Z'),/[٠-٩]/);
});

test('Paperclip copies ship the pinned MIT notice and a complete per-file inventory', () => {
 const notice=readFileSync('THIRD_PARTY_NOTICES.md','utf8');
 assert.match(notice,/Copyright \(c\) 2025 Paperclip AI/);
 assert.match(notice,/dc1adb7209bf8077983fdde8c1e8ab18405403b7/);
 assert.match(notice,/Permission is hereby granted, free of charge/);
 assert.match(notice,/THE SOFTWARE IS PROVIDED "AS IS"/);
 const files=readdirSync('components/paperclip',{recursive:true}).filter(file=>statSync(`components/paperclip/${file}`).isFile()).map(file=>`components/paperclip/${file}`).sort();
 const listed=[...notice.matchAll(/^\| `(components\/paperclip\/[^`]+)` \|/gm)].map(match=>match[1]).sort();
 assert.ok(files.length>0);
 assert.deepEqual(listed,files,'each copied file is listed exactly once');
});

test('the retired palette and display font are absent from shipped UI and design sources', () => {
 const retiredFont=['thman','yah'].join('');
 const grep=spawnSync('git',['grep','-in','-e',retiredFont,'--',':/'],{encoding:'utf8'});
 assert.equal(grep.status,1,grep.stdout||grep.stderr||'literal retired-font grep must have no matches');
 for(const directory of ['app','lib','components','design']) for(const file of readdirSync(directory,{recursive:true})) {
  assert.doesNotMatch(file,new RegExp(retiredFont,'i'));
  if(!/\.(?:tsx?|mjs|css|html)$/.test(file)) continue;
  assert.doesNotMatch(readFileSync(`${directory}/${file}`,'utf8'),new RegExp(String.raw`--(?:bg|panel|line|text|mint|gold)(?![\w-])|#(?:0e171f|101a24|394c5c|e7edf1|bac8d1|a8e1d3|ddc29c)\b|${retiredFont}`,'i'),`${directory}/${file}`);
 }
});

// Every face is bundled by next/font and served from /_next/static/media (app.spec.ts checks the requests).
test('public contains no font files, including renamed font binaries', () => {
 const files=existsSync('public')?readdirSync('public',{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()).map(entry=>`${entry.parentPath}/${entry.name}`):[];
 for(const file of files) {
  assert.doesNotMatch(file,/\.(?:otf|ttf|woff2?|eot|ttc)$/i);
  const head=readFileSync(file).subarray(0,4);
  assert.ok(!['OTTO','wOFF','wOF2','ttcf','true','typ1'].includes(head.toString('ascii'))&&!head.equals(Buffer.from([0,1,0,0])),`${file} is a font`);
 }
});

test('a work date with hour and minute shows the same instant in the zone asked for, and in the viewer zone when none is given', async () => {
 const {workDate}=await import('../lib/work-date.mjs');
 const instant='2026-11-09T04:59:00Z', time={hour:'2-digit',minute:'2-digit'};
 assert.match(workDate(instant,{...time,timeZone:'UTC'}),/04:59/);
 assert.match(workDate(instant,{...time,timeZone:'Africa/Cairo'}),/06:59/);
 assert.doesNotMatch(workDate(instant,{...time,timeZone:'UTC'}),/[٠-٩]/);
 const viewer=new Intl.DateTimeFormat().resolvedOptions().timeZone;
 assert.equal(workDate(instant,{...time,timeZone:undefined}),workDate(instant,{...time,timeZone:viewer}));
 assert.equal(workDate('2026-11-09T04:59:00Z'),workDate('2026-11-09T23:59:00Z'),'without extras the date is still the UTC day');
});

test('a failed server action writes one structured log line with its name and no secret values', async () => {
 const {withActionLog,logActionFailure,companyContext}=await import('../lib/diagnostics.mjs');
 const env={SUPABASE_SERVICE_ROLE_KEY:'service-role-value-1234',WEBHOOK_ENCRYPTION_KEY:'webhook-key-value-5678',NODE_ENV:'production'};
 const lines=[];

 const form=new FormData(); form.set('company','0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90'); form.set('slug','pq-learning'); form.set('secret','must-not-appear-in-the-log');
 const changeMember=withActionLog('changeMember',async()=>{ const error=new Error('invite failed for key service-role-value-1234 with token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl and code 123456'); error.status=422; throw error; },{write:line=>lines.push(line),env});
 await assert.rejects(changeMember(form),/invite failed/);
 assert.equal(lines.length,1);
 const entry=JSON.parse(lines[0]);
 assert.deepEqual([entry.event,entry.action,entry.outcome,entry.status,entry.errorClass],['server_action_failed','changeMember','threw',422,'Error']);
 assert.match(entry.message,/invite failed for key \[redacted\]/);
 assert.deepEqual([entry.company,entry.slug],['0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90','pq-learning']);
 for(const secret of ['must-not-appear-in-the-log','service-role-value-1234','webhook-key-value-5678','eyJhbGciOiJIUzI1NiJ9','123456']) assert.ok(!lines[0].includes(secret),secret);
 logActionFailure('saveLanguage',{message:'permission denied',code:'42501'},{write:line=>lines.push(line),env});
 logActionFailure('revokeAgentKey',{message:'no key matched'},{write:line=>lines.push(line),env,form});
 const handled=JSON.parse(lines[2]);
 assert.deepEqual([handled.action,handled.outcome,handled.company,handled.slug],['revokeAgentKey','returned','0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90','pq-learning']);
 const bad=new FormData(); bad.set('company','not-an-id'); bad.set('slug','Has Spaces and \n newline');
 assert.deepEqual(companyContext(bad),{company:null,slug:null});
 // An action called with plain values (#5787) names its Company the same way, and nothing else it was sent.
 const writeSkill=withActionLog('writeSkill',async()=>{ throw new Error('no answer'); },{write:line=>lines.push(line),env});
 await assert.rejects(writeSkill({company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',slug:'pq-learning',content:'must-not-appear-in-the-log'}),/no answer/);
 const plain=JSON.parse(lines[3]);
 assert.deepEqual([plain.action,plain.company,plain.slug,lines[3].includes('must-not-appear')],['writeSkill','0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90','pq-learning',false]);
 const returned=JSON.parse(lines[1]);
 assert.deepEqual([returned.action,returned.outcome,returned.code,returned.message],['saveLanguage','returned','42501','permission denied']);
});

test('a chat open writes one line of each step\'s whole milliseconds, with ids only',async()=>{
 const {chatOpenLine}=await import('../lib/diagnostics.mjs');
 const entry=JSON.parse(chatOpenLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90',conversation:'not an id; drop table',steps:{frame:12.4,sidebar:80.6,record:NaN,body:5,done:301}},{now:new Date('2026-11-18T10:00:00Z')}));
 assert.deepEqual(entry,{event:'chat_opened',at:'2026-11-18T10:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',conversation:null,render:'open',ms:{frame:12,sidebar:81,done:301}});
 // The kind of render (#762): a prefetch and a refresh say so; anything else is an open.
 assert.equal(JSON.parse(chatOpenLine({company:'x',conversation:'y',steps:{},render:'prefetch'})).render,'prefetch');
 assert.equal(JSON.parse(chatOpenLine({company:'x',conversation:'y',steps:{},render:'refresh'})).render,'refresh');
 assert.equal(JSON.parse(chatOpenLine({company:'x',conversation:'y',steps:{},render:'<script>'})).render,'open');
});

test('a new chat\'s open writes one line of its steps in the chat_opened shape, with the Company\'s id alone (#4909)',async()=>{
 const {newChatOpenLine}=await import('../lib/diagnostics.mjs');
 const line=(more={})=>JSON.parse(newChatOpenLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90',agent:'x',steps:{frame:12.4,opening:20.2,reads:31,firstByte:31.6,body:5,done:301},...more},{now:new Date('2026-12-24T10:00:00Z')}));
 assert.deepEqual(line(),{event:'new_chat_opened',at:'2026-12-24T10:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',render:'open',ms:{frame:12,opening:20,reads:31,firstByte:32,done:301}});
 assert.deepEqual([line({render:'prefetch'}).render,line({render:'<script>'}).render],['prefetch','open']);
});

test('a Settings open writes one line in the chat_opened shape, with its section and its kind of render (#898)',async()=>{
 const {settingsOpenLine,settingsRenderKind}=await import('../lib/diagnostics.mjs');
 const entry=JSON.parse(settingsOpenLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90',section:'agents',steps:{frame:20.4,reads:61.5,firstByte:63.2,done:140,body:7}},{now:new Date('2026-11-26T19:00:00Z')}));
 assert.deepEqual(entry,{event:'settings_opened',at:'2026-11-26T19:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',section:'agents',render:'open',ms:{frame:20,reads:62,firstByte:63,done:140}});
 // A section that is no Settings section is no value of the line.
 assert.equal(JSON.parse(settingsOpenLine({company:'x',section:'<script>',steps:{}})).section,null);
 const headers=values=>({get:name=>values[name]??null});
 const query={section:'agents',agent:'a'};
 assert.equal(settingsRenderKind(headers({'next-router-prefetch':'1'}),'pq',query),'prefetch');
 // Moving to another section is an open; the same section and Agent drawn again, in any order of the address, a refresh.
 assert.equal(settingsRenderKind(headers({rsc:'1',referer:'http://x/c/pq/settings?section=models'}),'pq',query),'open');
 assert.equal(settingsRenderKind(headers({rsc:'1',referer:'http://x/c/pq/settings?agent=a&section=agents'}),'pq',query),'refresh');
 assert.equal(settingsRenderKind(headers({rsc:'1',referer:'http://x/c/pq/home'}),'pq',query),'open');
 assert.equal(settingsRenderKind(headers({}),'pq',query),'open');
});

test('an Engine\'s change of state is one line with its cause, and a failed call names why (#772)',async()=>{
 const {engineStateLine}=await import('../lib/diagnostics.mjs');
 const {failureCause}=await import('../lib/engine/transport.mjs');
 assert.deepEqual(JSON.parse(engineStateLine({engine:'hermes-rs:8642',state:'down',cause:'timedOut'},{now:new Date('2026-11-25T10:00:00Z')})),{event:'engine_state',at:'2026-11-25T10:00:00.000Z',engine:'hermes-rs:8642',listener:'api',state:'down',cause:'timedOut'});
 assert.deepEqual(JSON.parse(engineStateLine({engine:'h',listener:'management',state:'slow',cause:'timedOut'},{now:new Date('2026-11-25T10:00:00Z')})),{event:'engine_state',at:'2026-11-25T10:00:00.000Z',engine:'h',listener:'management',state:'slow',cause:'timedOut'});
 assert.equal(JSON.parse(engineStateLine({engine:'h',state:'slow',cause:'timedOut'})).state,'slow');
 assert.equal(JSON.parse(engineStateLine({engine:'h',state:'up',cause:'timedOut'})).cause,null);
 assert.equal(JSON.parse(engineStateLine({engine:'h',state:'down',cause:'anything'})).cause,'failed');
 assert.equal(failureCause(Object.assign(new Error('The operation was aborted due to timeout'),{name:'TimeoutError'})),'timedOut');
 assert.equal(failureCause(Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNREFUSED'}})),'refused');
 assert.equal(failureCause(Object.assign(new TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}})),'nameNotFound');
 assert.equal(failureCause(Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}})),'noNetwork');
 assert.equal(failureCause(new Error('other')),'failed');
});

test('an apps read that failed is one line with its cause, ids only (#770)',async()=>{
 const {appsUnreadLine}=await import('../lib/diagnostics.mjs');
 assert.deepEqual(JSON.parse(appsUnreadLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90',agent:'x',cause:'refused'},{now:new Date('2026-11-25T10:00:00Z')})),{event:'apps_unread',at:'2026-11-25T10:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',agent:null,cause:'refused'});
 assert.equal(JSON.parse(appsUnreadLine({company:'x',agent:'y',cause:'secret text'})).cause,'failed');
 const {liveVoiceHeldLine}=await import('../lib/diagnostics.mjs');
 assert.deepEqual(JSON.parse(liveVoiceHeldLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90'},{now:new Date('2026-12-06T10:00:00Z')})),{event:'live_voice_held',at:'2026-12-06T10:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90'});
 assert.equal(JSON.parse(liveVoiceHeldLine({company:'not an id'})).company,null);
});

test('a page render is told apart as an open, a prefetch or a refresh from the router\'s headers (#762)',async()=>{
 const {renderKind}=await import('../lib/diagnostics.mjs');
 const path='/c/pq-learning/conversations/0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
 assert.equal(renderKind(new Headers(),path),'open');
 assert.equal(renderKind(new Headers({rsc:'1','next-router-prefetch':'1',referer:'http://app/c/pq-learning/numbers'}),path),'prefetch');
 assert.equal(renderKind(new Headers({rsc:'1',referer:`http://app${path}`}),path),'refresh');
 assert.equal(renderKind(new Headers({rsc:'1',referer:'http://app/c/pq-learning/numbers'}),path),'open');
 assert.equal(renderKind(new Headers({rsc:'1'}),path),'open');
});

test('a page read whole ahead of a press is a prefetch in the log, and still carries what an open does (#5459)',async()=>{
 const {renderKind,settingsRenderKind,carriesWholePage}=await import('../lib/diagnostics.mjs');
 const {readAheadHeader}=await import('../lib/read-ahead.mjs');
 const path='/c/pq-learning/conversations/0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
 // What Next.js sends for it is an open's request to the letter (no `next-router-prefetch`), and the mark lib/link.tsx adds.
 const ahead=referer=>new Headers({rsc:'1',[readAheadHeader]:'1',referer:`http://app${referer}`});
 assert.equal(renderKind(ahead('/c/pq-learning/numbers'),path),'prefetch');
 assert.equal(settingsRenderKind(ahead('/c/pq/settings?section=models'),'pq',{section:'agents'}),'prefetch');
 // The page shown, read again, stays a refresh: nobody waited for either.
 assert.equal(renderKind(ahead(path),path),'refresh');
 // The press opens the page read ahead, so it holds what an open's does; the short prefetch and a refresh do not.
 assert.equal(carriesWholePage(ahead('/c/pq-learning/numbers'),path),true);
 assert.equal(carriesWholePage(new Headers(),path),true);
 assert.equal(carriesWholePage(new Headers({rsc:'1',referer:'http://app/c/pq-learning/numbers'}),path),true);
 assert.equal(carriesWholePage(new Headers({rsc:'1','next-router-prefetch':'1'}),path),false);
 assert.equal(carriesWholePage(ahead(path),path),false);
});

test('a message sent writes one line of its steps to the Engine, with ids and whole milliseconds only (#4379)',async()=>{
 const {messageSentLine}=await import('../lib/diagnostics.mjs');
 const company='0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90'; const now=new Date('2026-12-23T10:00:00Z');
 assert.deepEqual(JSON.parse(messageSentLine({company,conversation:'not an id',state:'started',session:'resumed',steps:{checked:12.2,session:80.5,open:98.4,done:143.7,body:5},message:'secret words'},{now})),
  {event:'message_sent',at:'2026-12-23T10:00:00.000Z',company:company.toLowerCase(),conversation:null,state:'started',session:'resumed',ms:{checked:12,session:81,open:98,done:144}});
 const refused=JSON.parse(messageSentLine({company,conversation:company,state:'<b>',session:'secret',steps:{done:7}},{now}));
 assert.deepEqual([refused.state,refused.session],['refused',undefined]);
});

test('what a person waited for is one line each, with ids and whole milliseconds only (#762)',async()=>{
 const {waitLine,waitResponse,senderLimiter}=await import('../lib/diagnostics.mjs');
 const company='0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90'; const conversation='1b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
 const now=new Date('2026-11-25T10:00:00Z');
 assert.deepEqual(JSON.parse(waitLine({event:'message_drawn',company,conversation,ms:41.6,body:'secret words'},{now})),{event:'message_drawn',at:'2026-11-25T10:00:00.000Z',company:company.toLowerCase(),conversation,ms:42});
 // One way to measure the reply's wait (#1066): no `from` on its line, whatever the report says.
 assert.deepEqual(JSON.parse(waitLine({event:'reply_drawn',company,conversation:'not an id',ms:300,from:'stream'},{now})),{event:'reply_drawn',at:'2026-11-25T10:00:00.000Z',company:company.toLowerCase(),conversation:null,ms:300});
 assert.equal(waitLine({event:'run_started',company,conversation,ms:812}),null);
 assert.equal(waitLine({event:'chat_opened',company,conversation,ms:1}),null);
 assert.equal(waitLine({event:'message_drawn',company,conversation,ms:-1}),null);
 assert.equal(waitLine({event:'message_drawn',company,conversation,ms:Number.NaN}),null);
 // The browser's report: written once, an unknown event (`run_started` left with #1066) refused, rate-limited as a client error is.
 const lines=[]; const allowed=senderLimiter({perSender:2,ceiling:100});
 const post=body=>waitResponse(new Request('http://localhost/api/waits',{method:'POST',body:JSON.stringify(body)}),{sender:'address:1',write:line=>lines.push(line),allowed});
 assert.equal((await post({event:'message_drawn',company,conversation,ms:50})).status,204);
 assert.equal((await post({event:'run_started',company,conversation,ms:50})).status,400);
 assert.equal((await post({event:'reply_drawn',company,conversation,ms:50})).status,429);
 assert.equal(lines.length,1);
 assert.equal(JSON.parse(lines[0]).event,'message_drawn');
});

test('a setting save writes one line of each step\'s whole milliseconds, with ids and the setting\'s name only',async()=>{
 const {settingSaveLine}=await import('../lib/diagnostics.mjs');
 const entry=JSON.parse(settingSaveLine({company:'0B7E3A52-1c4d-4f6a-9b8e-2d5c7f1a3e90',setting:'model',status:200,steps:{signIn:9.6,queue:11.2,owner:40,reads:310.4,engineWrite:NaN,value:3,done:812.5}},{now:new Date('2026-11-23T10:00:00Z')}));
 assert.deepEqual(entry,{event:'agent_setting_saved',at:'2026-11-23T10:00:00.000Z',company:'0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90',setting:'model',status:200,ms:{signIn:10,queue:11,owner:40,reads:310,done:813}});
 // A setting name that is not one of ours, or any value, never reaches the line.
 assert.equal(JSON.parse(settingSaveLine({company:'nope',setting:'sk-ant-secret value',status:'x',steps:{}})).setting,null);
 assert.equal(JSON.parse(settingSaveLine({company:'nope',setting:'model',status:'x',steps:{}})).company,null);
});

test('a redirect from a server action is not logged as a failure',async()=>{
 const {withActionLog}=await import('../lib/diagnostics.mjs');
 const lines=[]; const redirect=Object.assign(new Error('NEXT_REDIRECT'),{digest:'NEXT_REDIRECT;replace;/c/x;307;'});
 await assert.rejects(withActionLog('workAction',async()=>{throw redirect;},{write:line=>lines.push(line)})(),redirect);
 assert.deepEqual(lines,[]);
});

test('the client error endpoint logs the message and stack of a page error without secrets, and refuses bad or excess reports',async()=>{
 const {clientErrorResponse,senderLimiter}=await import('../lib/diagnostics.mjs');
 const env={SUPABASE_JWT_SECRET:'jwt-secret-value-9999'};
 const send=(body,options={})=>clientErrorResponse(new Request('http://localhost/api/client-errors',{method:'POST',body:typeof body==='string'?body:JSON.stringify(body),headers:{'user-agent':'test-agent'}}),{env,...options});
 const lines=[];
 const ok=await send({source:'two-step',message:'Failed to fetch jwt-secret-value-9999',stack:'Error: Failed to fetch\n    at check (mfa.tsx:1:1)',path:'/all-brands?code=123456',stage:'verify',status:'0',code:'x'},{write:line=>lines.push(line)});
 assert.equal(ok.status,204);
 assert.equal(lines.length,1);
 const entry=JSON.parse(lines[0]);
 assert.deepEqual([entry.event,entry.source,entry.path,entry.stage,entry.userAgent],['client_error','two-step','/all-brands','verify','test-agent']);
 assert.match(entry.message,/Failed to fetch \[redacted\]/); assert.match(entry.stack,/at check/);
 assert.ok(!lines[0].includes('jwt-secret-value-9999')&&!lines[0].includes('123456'));
 assert.equal((await send('not json',{write:line=>lines.push(line)})).status,400);
 assert.equal((await send({source:'page'},{write:line=>lines.push(line)})).status,400);
 assert.equal((await send({message:'x'.repeat(9000)},{write:line=>lines.push(line)})).status,413);
 assert.equal(lines.length,1);
 let now=0; const allowed=senderLimiter({perSender:2,windowMs:1000,clock:()=>now});
 assert.deepEqual([allowed('a'),allowed('a'),allowed('a')],[true,true,false]); now=1500; assert.equal(allowed('a'),true);
});

test('every server action is wrapped so a thrown failure is logged',()=>{
 const files=readdirSync('app',{recursive:true}).map(file=>`app/${file}`).filter(file=>/\.tsx?$/.test(file)&&/^'use server'/.test(readFileSync(file,'utf8')));
 assert.ok(files.length>=5,files.join());
 for(const file of files) for(const line of readFileSync(file,'utf8').split('\n').filter(line=>/^export /.test(line))) assert.match(line,/^export const (\w+)=withActionLog\('\1',/,`${file}: ${line.slice(0,60)}`);
});

test('a failed app sign-in\'s log line is redacted whole before it is bounded, so no part of a secret is left (#914)', async () => {
  const { appSignInFailedLine } = await import('../lib/diagnostics.mjs');
  const secret = 'S'.repeat(40);
  const line = JSON.parse(appSignInFailedLine({ app: 'meta-ads', reason: 'registration', detail: `${'a '.repeat(185)}${secret} and more` }, { env: {} }));
  assert.equal(line.message.length <= 400, true);
  assert.doesNotMatch(line.message, /SSSS/);
  assert.equal(JSON.parse(appSignInFailedLine({ app: 'meta-ads', reason: 'engine', detail: 'x' }, { env: {} })).reason, 'engine');
});

// Spec #864 (#883): a Conversation's messages are kept in the Engine only. Its terms say what was built: one session is
// its only record, gtmworks keeps one row about whose it is, a Step is the session's own tool call, and a Run is the
// Engine's, with a waiting message in the Engine's queue.
test('the glossary says a Conversation is its Engine session, with one row in gtmworks', () => {
 const glossary=readFileSync('GLOSSARY.md','utf8');
 const entry=term=>{ const start=glossary.indexOf(`**${term}**:`); assert.ok(start>=0,term); const next=glossary.indexOf('\n**',start+2); return glossary.slice(start,next<0?undefined:next); };
 assert.match(entry('Conversation'),/that session is its only record/);
 assert.match(entry('Conversation'),/gtmworks keeps one row for it/);
 assert.doesNotMatch(entry('Conversation'),/append-only record/);
 assert.match(entry('Step'),/the tool calls the session holds beside that reply/);
 // #1511: no private Conversation's message is a Run; every Company's is a Turn on the Engine's chat socket (ADR 0046).
 assert.match(entry('Run'),/A message in a private Conversation is no Run: it is a Turn on the Engine's own chat socket, in every Company/);
 assert.doesNotMatch(entry('Run'),/short-lived credential/);
});
