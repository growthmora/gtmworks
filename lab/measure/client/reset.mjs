// Takes back what the walk made, by the product's own buttons where there are some, else in the fake Engine and the database.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { signIn, origin, door } from '../walk.mjs';
const S=process.env.CLIENT_OUT??`${tmpdir()}/gtmworks-client`;
mkdirSync(`${S}/out`,{recursive:true});
const co=`${origin}/c/copperleaf-coffee`, CS='cs-326d08fcfee7478fbff70f392ad45664', CW='ag-c0a1eaf0000040008000000000000001';
const sql=text=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U','supabase_admin','-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8'}).trim();
const {page,browser}=await signIn(); const pause=ms=>page.waitForTimeout(ms);
const tried=async(what,run)=>{ try { await run(); console.log('reset',what); } catch(e) { console.log('reset: nothing to do or failed:',what,String(e.message).split('\n')[0]); } };
page.setDefaultTimeout(6000);
await tried('project',async()=>{ await page.goto(`${co}/chats`); await pause(2500); await page.getByRole('button',{name:'More: Hb Harbor Lane'}).click(); await page.getByRole('menuitem',{name:'Delete project'}).click(); await page.locator('dialog[open]').getByRole('button',{name:'Delete project'}).click(); await pause(2000); });
await tried('business line',async()=>{ await page.goto(`${co}/settings?section=lines`); await pause(2000); await page.getByRole('button',{name:/Remove.*Hb Harbor Lane/}).click(); await pause(1500); await page.locator('.app-content').last().getByRole('button',{name:/^Remove/}).last().click(); await pause(2500); });
await tried('app',async()=>{ await page.goto(`${co}/settings?section=apps&app=hb-shop`); await pause(2000); await page.locator('#app-off').click(); await page.locator('#app-off-go').click(); await pause(2500); });
await browser.close();
// The Company knowledge as it was before the first walk is written down once, and put back each time.
const was=`${S}/out/original-knowledge.md`;
if(!existsSync(was)) writeFileSync(was,await door(`return fake.settings.skills.get('${CS}').get('company-knowledge')`));
const knowledge=readFileSync(was,'utf8');
await door(`const s=fake.settings; const cs='${CS}', cw='${CW}';
s.routineAsks=()=>null;
s.skills.get(cs).set('company-knowledge',${JSON.stringify(knowledge)});
for(const k of [...s.skills.get(cs).keys()]) if(k.startsWith('line-hb-')) s.skills.get(cs).delete(k);
for(const [p,m] of s.skills) for(const k of [...m.keys()]) if(k.startsWith('hb-')) { m.delete(k); s.workedSkills?.get(p)?.delete(k); s.learnedSkills?.get(p)?.delete(k); s.learnedAt?.delete(p+':'+k); }
for(const k of [...s.files.keys()]) { if(k.includes('/Hb ')) s.files.delete(k); else s.files.set(k,s.files.get(k).filter(f=>!/^(Hb |harbor-lane)/.test(f.name))); }
for(const k of [...(s.fileBytes?.keys()??[])]) if(/Hb |harbor-lane/.test(k)) s.fileBytes.delete(k);
for(const chat of s.botChats?.values()??[]) { const session=s.sessions.get(chat.id); if(session?.messages) session.messages=session.messages.filter(m=>!/Hb:|Harbor Lane|Low Tide|^\\/learn/.test(String(m.content))); }
return 1`);
await door(`return 1`);
sql(`delete from plan_board.boards where name like 'Hb %';`);
if(existsSync(`${S}/out/made.json`)) { const ids=JSON.parse(readFileSync(`${S}/out/made.json`,'utf8'));
 if(ids.length) { const list=ids.map(id=>`'${id}'`).join(',');
  const children=sql(`select conrelid::regclass from pg_constraint where confrelid='public.conversations'::regclass`).split('\n');
  sql(`set session_replication_role=replica; ${children.map(t=>`delete from ${t} where conversation_id in (${list});`).join(' ')} delete from public.conversations where id in (${list});`);
  console.log('reset conversations',ids.length); }
 writeFileSync(`${S}/out/made.json`,'[]'); }
