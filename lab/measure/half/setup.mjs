// my own data, all prefixed Hw: two chats to go between, a chat with a file, a chat with words said last week
import { execFileSync } from 'node:child_process';
import { door, answer } from '../walk.mjs';
import { long } from './text.mjs';
export const sql=(text,as='postgres')=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U',as,'-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8',maxBuffer:1<<26});
const q=v=>`'${String(v).replaceAll("'","''")}'`;
const [company,maya]=sql(`select c.id,p.id from public.companies c, public.people p where c.slug='copperleaf-coffee' and p.name='Maya Chen'`).trim().split('|');
export const agent=name=>{ const [id,profile]=sql(`select id,profile from public.hermes_agents where company_id='${company}' and name=${q(name)}`).trim().split('|'); return {id,name,profile}; };
export const ids={designer:'4877a000-0000-4000-8000-000000000001',researcher:'4877a000-0000-4000-8000-000000000002',file:'4877a000-0000-4000-8000-000000000003',words:'4877a000-0000-4000-8000-000000000004'};
export async function chat(id,who,title,messages) {
 const a=agent(who), session='hw-'+id.slice(-4), now=Math.floor(Date.now()/1000);
 await door(`fake.settings.sessions.set(${JSON.stringify(session)},{profile:${JSON.stringify(a.profile)},messages:${JSON.stringify(messages)},started_at:${messages[0].timestamp},source:'tui',model:'',cwd:'~'}); fake.settings.sessionTitles.set(${JSON.stringify(a.profile+':'+session)},${JSON.stringify(title)}); return 1;`);
 const last=messages.at(-1).timestamp, at=s=>q(new Date(s*1000).toISOString());
 sql(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at,kept_agent_id) values ('${id}','${company}','${maya}','${a.id}',${q(a.name)},'${session}',${at(messages[0].timestamp)},${at(last)},${at(now)},'${a.id}') on conflict (id) do update set last_message_at=excluded.last_message_at, read_at=excluded.read_at`);
}
const turns=(subject,n,start,extra={})=>Array.from({length:n},(_,at)=>[{role:'user',content:`Hw ${subject}: question ${at+1}`,timestamp:start+at*600,id:4877000+Math.floor(Math.random()*1e7)},{role:'assistant',content:extra[at]??`Answer ${at+1} about the ${subject}. Keep the first line short and name the price once. Two sentences on taste, then the offer, then the date.\n\n- one thing to check\n- one thing to change\n\nLast month the shorter line was opened more often.`,finish_reason:'stop',timestamp:start+at*600+60,id:4877000+Math.floor(Math.random()*1e7)}]).flat();
export async function base() {
 const now=Math.floor(Date.now()/1000), day=86400;
 await chat(ids.designer,'Content Designer','Hw poster for the tasting',turns('poster',8,now-8*600-30));
 await chat(ids.researcher,'Market Researcher','Hw prices at the two cafés',turns('prices',8,now-8*600-20));
 const profile=agent('Web Editor').profile, folder='/opt/data/work/'+profile;
 const body='# Hw menu card\n\n## Drinks\n\n- Filter, 3.20\n- Flat white, 3.80\n- Cold brew, 4.00\n\n## With it\n\nFig and toffee slice, 2.90. Baked on Friday, sold until it is gone.\n\n## Small print\n\n'+Array.from({length:12},(_,n)=>`Line ${n+1}: oat and soy at no extra cost, ask at the counter.`).join('\n\n')+'\n';
 await door(`const folder=${JSON.stringify(folder)}, list=(fake.settings.files.get(folder)??[]).filter(one=>one.name!=='hw-menu-card.md'), body=${JSON.stringify(body)}; list.push({name:'hw-menu-card.md',size:body.length}); fake.settings.files.set(folder,list); fake.settings.fileBytes.set(folder+'/hw-menu-card.md',{body,type:'text/markdown'}); return 1;`);
 await chat(ids.file,'Web Editor','Hw menu card for the counter',[{role:'user',content:'Hw write the menu card for the counter',timestamp:now-5000,id:4877901},{role:'assistant',content:'Here is the menu card. The prices are the ones on the shop page.\nMEDIA:/work/'+profile+'/hw-menu-card.md',finish_reason:'stop',timestamp:now-4940,id:4877902}]);
 const words=turns('window display',30,now-6*day-20000,{9:'For the window we settled on this: the copper kettle stands on the green ribbon, and the price card says Hw cinnamon morning, one line only. Nothing else in the window that week.'});
 await chat(ids.words,'Community Host','Hw window display',words);
 await answer('Hw231',long);
}
if(process.argv[1].endsWith('setup.mjs')) { await base(); console.log('set'); }
