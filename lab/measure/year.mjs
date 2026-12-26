// A year of work in the demo Company, after up.sh and team.sh: node lab/measure/year.mjs
// 480 private chats of Maya's (360 of them marked Done), 340 finished Tasks and 30 open ones, a Plan board of 420 open and 400
// archived cards beside ten boards of 40, a Team chat of 1,200 messages, one private chat of 600 and a year of the log.
// All of it invented. It writes only to the local test database and the local fake Engine.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const sql=(text,as='postgres')=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U',as,'-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8',maxBuffer:1<<28});
const door=async code=>{ const said=await fetch('http://127.0.0.1:8655/eval',{method:'POST',body:JSON.stringify({code})}); const text=await said.text(); if(!said.ok) throw new Error(text); return JSON.parse(text); };
const quote=value=>value===null?'null':`'${String(value).replaceAll("'","''")}'`;
const [company,maya]=sql(`select c.id,p.id from public.companies c, public.people p where c.slug='copperleaf-coffee' and p.name='Maya Chen'`).trim().split('|');
const people=sql(`select id from public.people where name in ('Maya Chen','Jonah Reed','Layla Haddad','Theo Park') order by name`).trim().split('\n');
const agents=sql(`select id,name,profile from public.hermes_agents where company_id='${company}' order by name`).trim().split('\n').map(line=>line.split('|')).map(([id,name,profile])=>({id,name,profile}));
const now=Math.floor(Date.now()/1000), day=86400;

const things=['launch email','reel script','landing page','caption set','ad copy','brew guide','price list','press note','survey','menu card','photo brief','newsletter','event plan','partner letter','keyword list','report'];
const seasons=['Winter blend','Ramadan offer','Cold brew','Spring tasting','Subscriber box','Office coffee','Barista class','Decaf range','Gift cards','Summer pop-up','Harvest story','Single origin'];
const name=at=>`${seasons[at%seasons.length]} ${things[Math.floor(at/seasons.length)%things.length]} ${1+Math.floor(at/(seasons.length*things.length))}.${at%7+1}`;
const words=['Keep the first line short and name the price once.','The second version read better with the photo beside it.','Two sentences on taste, then the offer, then the button.','Last month the shorter subject line opened more often.','Say when it ends, and what happens after that.'];
const said=(at,many=3)=>Array.from({length:many},(_,one)=>words[(at+one)%words.length]).join(' ');

// The Engine's side: the chats' sessions, the Team chat's older messages, and the finished Tasks.
const chats=Array.from({length:480},(_,at)=>({id:randomUUID(),session:`year-${String(at).padStart(3,'0')}`,agent:agents[at%agents.length],title:name(at),at:now-Math.floor((at+1)*364/480*day),done:at>=120}));
await door(`const chats=${JSON.stringify(chats)}, words=${JSON.stringify(words)}, now=${now};
 const said=(at,many=3)=>Array.from({length:many},(_,one)=>words[(at+one)%words.length]).join(' ');
 let row=0; for(const [at,chat] of chats.entries()) { const long=at===0?300:4, messages=[]; for(let turn=0;turn<long;turn++) { const when=chat.at-(long-turn)*600;
   messages.push({role:'user',content:turn?'Now make it shorter, part '+(turn+1):'Write the '+chat.title,timestamp:when,id:900000+row++},{role:'assistant',content:'## Version '+(turn+1)+'\\n\\n'+said(at+turn,5)+'\\n\\n- '+said(at,1)+'\\n- '+said(at+1,1)+'\\n\\n'+said(turn,4),finish_reason:'stop',timestamp:when+60,id:900000+row++}); }
  fake.settings.sessions.set(chat.session,{profile:chat.agent.profile,messages,started_at:messages[0].timestamp,source:'tui',model:'',cwd:'~'}); fake.settings.sessionTitles.set(chat.agent.profile+':'+chat.session,chat.title); if(chat.done) fake.settings.archivedSessions.add(chat.agent.profile+':'+chat.session); }
 const team=fake.settings.sessions.get('copperleaf-team-chat'), first=team.messages[0].timestamp, older=[]; const who=['Maya Chen','Jonah Reed','Layla Haddad','Theo Park'];
 for(let at=0;at<600;at++) { const when=first-(600-at)*43000; older.push({role:'user',content:'Message from '+who[at%4]+': '+said(at,2),timestamp:when},{role:'assistant',content:said(at+1,4),timestamp:when+120}); }
 team.messages.unshift(...older); team.started_at=older[0].timestamp; return team.messages.length;`);
const tasks=Array.from({length:370},(_,at)=>({id:`t_${(0xa0000000+at).toString(16)}`,title:name(at+40),at:now-Math.floor((at+1)*364/370*day),status:at<30?['triage','blocked','review','triage','scheduled'][at%5]:'done',agent:agents[at%agents.length].profile}));
await door(`const k=fake.settings.kanban, tasks=${JSON.stringify(tasks)}, words=${JSON.stringify(words)}; const base=k.tasks.at(-1);
 for(const [at,one] of tasks.entries()) { const done=one.status==='done', run=9000+at; k.tasks.push({...base,id:one.id,title:one.title,body:words[at%5]+'\\n\\n- [x] Draft\\n- ['+(done?'x':' ')+'] Check',assignee:one.agent,status:one.status,created_at:one.at-7200,started_at:done?one.at-3600:null,completed_at:done?one.at:null,idempotency_key:null,result:null});
  k.events.push({id:900000+at*3,task_id:one.id,run_id:null,kind:'created',payload:{assignee:one.agent,status:'ready'},created_at:one.at-7200}); if(done) { k.events.push({id:900001+at*3,task_id:one.id,run_id:run,kind:'completed',payload:null,created_at:one.at});
   k.runs.push({...k.runs.at(-1),id:run,task_id:one.id,profile:one.agent,status:'done',started_at:one.at-3600,ended_at:one.at,outcome:'completed',summary:words[(at+2)%5]}); }
  k.comments.push({id:900000+at,task_id:one.id,author:['Maya Chen','Jonah Reed'][at%2],body:words[(at+1)%5],created_at:one.at-1800}); }
 return k.tasks.length;`);

// gtmworks's side: whose chat each one is, and what was read of it.
const stamp=seconds=>quote(new Date(seconds*1000).toISOString());
sql(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at,kept_agent_id,archived_at,archived_by,session_archived) values ${chats.map(chat=>
 `('${chat.id}','${company}','${maya}','${chat.agent.id}',${quote(chat.agent.name)},'${chat.session}',${stamp(chat.at-9000)},${stamp(chat.at)},${stamp(chat.at+60)},'${chat.agent.id}',${chat.done?`${stamp(chat.at+3600)},'${maya}',true`:'null,null,null'})`).join(',\n')};`);

// The Plan board Add-on's side.
const boards=[{id:randomUUID(),name:'Content calendar',open:420,put:400},...seasons.slice(0,10).map(one=>({id:randomUUID(),name:`${one} campaign`,open:40,put:0}))];
const lists=['Ideas','Brief & Copy','Design','Review','Published'], out={boards:[],lists:[],labels:[],cards:[],members:[],marked:[],checklists:[],items:[],comments:[],activity:[]}; let step=0;
for(const board of boards) {
 const made=now-360*day; out.boards.push(`('${board.id}','${company}',${quote(board.name)},'${maya}',${stamp(made)},'company',${board.open+board.put})`);
 const kept=lists.map((list,at)=>({id:randomUUID(),list,at})); for(const one of kept) out.lists.push(`('${one.id}','${company}','${board.id}',${quote(one.list)},${(one.at+1)*1e12},'${maya}',${stamp(made)})`);
 const labels=[['Launch','green'],['Email','yellow'],['Social','orange'],['Paid','red'],['Print','purple'],['Shop','blue']].map(([label,colour])=>({id:randomUUID(),label,colour})); for(const one of labels) out.labels.push(`('${one.id}','${company}','${board.id}',${quote(one.label)},'${one.colour}','${maya}',${stamp(made)})`);
 for(let at=0;at<board.open+board.put;at++) {
  const put=at>=board.open, list=kept[put?4:at<board.open*0.25?at%4:4], id=randomUUID(), due=put||list.at===4?now-(at%340+5)*day:now+(at%40-6)*day, born=due-20*day, person=people[at%people.length];
  out.cards.push(`('${id}','${company}','${board.id}','${list.id}',${quote(name(at+step))},${(at+1)*1e9},${put?stamp(due+3*day):'null'},'${person}',${stamp(born)},${stamp(due)},${stamp(due-4*day)},${list.at===4},${quote(said(at,3))},${at+1})`);
  out.members.push(`('${company}','${board.id}','${id}','${person}','${maya}',${stamp(born)})`); out.marked.push(`('${company}','${board.id}','${id}','${labels[at%6].id}',${stamp(born)})`);
  out.activity.push(`('${company}','${board.id}','${list.id}','${id}','${person}',${stamp(born)},'card.created',null,${quote(JSON.stringify({list:list.id,name:name(at+step),position:(at+1)*1e9}))})`);
  for(let more=0;more<4;more++) out.activity.push(`('${company}','${board.id}','${list.id}','${id}','${person}',${stamp(born+(more+1)*day)},'card.described',null,null)`);
  if(at%2===0) { const checklist=randomUUID(); out.checklists.push(`('${checklist}','${company}','${board.id}','${id}','Before it goes out',1000000,'${maya}',${stamp(born)})`); for(let item=0;item<4;item++) out.items.push(`('${randomUUID()}','${company}','${board.id}','${checklist}',${quote(['Draft','Photo','Check','Date'][item])},${(item+1)*1e6},${list.at===4||item<at%4},'${maya}',${stamp(born)})`); }
  if(at%3===0) { const comment=randomUUID(); out.comments.push(`('${comment}','${company}','${board.id}','${id}','${people[(at+1)%4]}',${quote(said(at,2))},${stamp(born+2*day)})`); out.activity.push(`('${company}','${board.id}','${list.id}','${id}','${people[(at+1)%4]}',${stamp(born+2*day)},'comment.added',null,${quote(JSON.stringify({comment}))})`); }
 } step+=97; }
const columns={boards:'id,company_id,name,made_by,made_at,visibility,cards_numbered',lists:'id,company_id,board_id,name,position,created_by,created_at',labels:'id,company_id,board_id,name,colour,created_by,created_at',
 cards:'id,company_id,board_id,list_id,name,position,archived_at,created_by,created_at,due_at,start_at,complete,description,number',members:'company_id,board_id,card_id,person_id,added_by,added_at',marked:'company_id,board_id,card_id,label_id,added_at',
 checklists:'id,company_id,board_id,card_id,name,position,created_by,created_at',items:'id,company_id,board_id,checklist_id,name,position,checked,created_by,created_at',comments:'id,company_id,board_id,card_id,person_id,body,made_at',activity:'company_id,board_id,list_id,card_id,person_id,at,kind,before,after'};
const table={members:'card_members',marked:'card_labels',items:'checklist_items'};
sql(`begin; set local session_replication_role=replica;\n${Object.entries(out).map(([kind,rows])=>`insert into plan_board.${table[kind]??kind}(${columns[kind]}) values ${rows.join(',\n')};`).join('\n')}
 insert into plan_board.members(company_id,board_id,person_id,role,added_by) select '${company}',b.id,m.person_id,m.role,'${maya}' from plan_board.boards b cross join (select person_id,role from plan_board.members where company_id='${company}') m where b.company_id='${company}' on conflict do nothing;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,action,details,source,source_id,created_at) select '${company}','${maya}','person','Maya Chen','card',900000+at%300,'card_changed','{}'::jsonb,'work_activity',900000+at,now()-(at||' hours')::interval from generate_series(1,6000) at;
 commit; analyze;`,'supabase_admin');
console.log(JSON.stringify({chats:chats.length,tasks:tasks.length,cards:out.cards.length,activity:out.activity.length,boards:boards.length}));
