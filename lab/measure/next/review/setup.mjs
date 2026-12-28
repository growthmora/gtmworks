// My own setting, all named "Hr": ten Tasks of three Agents waiting for review (two with a file, one with a picture), and one
// Plan board with a campaign's cards that Jonah (Member) and Theo (Observer) can open. Local test database and fake Engine only.
//   node setup.mjs tasks | board | clean
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { door } from '../report/lab/measure/walk.mjs';
const S='/tmp/claude-0/s/494025692338/scratchpad';
export const sql=(text,as='postgres')=>execFileSync('docker',['exec','-i','supabase_db_repo','psql','-U',as,'-d','postgres','-At','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8'});
const company='326d08fc-fee7-478f-bff7-0f392ad45664';
const who=Object.fromEntries(sql(`select name,id from public.people`).trim().split('\n').map(line=>line.split('|')));
const A={copy:'ag-c0a1eaf0000040008000000000000001',design:'ag-c0a1eaf0000040008000000000000004',seo:'ag-c0a1eaf0000040008000000000000003'};
export const tasks=[
 ['copy','Hr Tasting week captions','Six captions for the tasting week. Name the price once.','Six captions, warm and short. The price (95 EGP) is in the second one only.\n\n1. First cool morning. The autumn roast is on the bar.\n2. Toffee and fig, 95 EGP a bag.\n3. Bring a friend, taste it together.\n4. Saturday, ten to one.\n5. Slow mornings are back.\n6. Last bags of the harvest.'],
 ['copy','Hr Tasting invite email','The invitation email for Saturday the 17th, with the booking line.','The invite is written. It books by reply, and names the hours twice.','hr-tasting-invite.md'],
 ['design','Hr Window poster for the tasting','A portrait poster for the window: date, hours, one line.','One poster, portrait, warm palette.','hr-window-poster.png'],
 ['seo','Hr Gift card landing page','Copy for the gift card page: headline, three reasons, one button.','Headline, three reasons and the button are in the file.','hr-gift-card-page.md','attach'],
 ['seo','Hr Cold brew search keywords','Twenty search phrases for cold brew, grouped.','Twenty phrases in four groups: buy, make, compare, gift.'],
 ['copy','Hr Menu price line','One line under the autumn drinks with the price.','“Autumn roast, poured or bagged. From 55 EGP.”'],
 ['design','Hr Reel cut list','Cut list for a 20 second reel of the roast.','Seven cuts, 20 seconds: beans, drum, pour, cup, window, hands, price card.'],
 ['seo','Hr Partner café letter','A short letter to a café that may stock the roast.','Four short paragraphs; asks for a tasting visit next week.'],
 ['copy','Hr Newsletter subject lines','Five subject lines for the autumn letter.','1. Autumn is in the cup\n2. Toffee, fig and a cool morning\n3. The roast is back\n4. Saturday, come taste\n5. Your first cool cup'],
 ['design','Hr Loyalty card text','The words on the back of the loyalty card.','“Nine cups, the tenth is ours.”'],
];
const files={
 'hr-tasting-invite.md':'# Come taste the autumn roast\n\nHello,\n\nThe autumn roast is here: toffee, fig and a soft finish.\n\n## When\n\nSaturday 17 October, from ten to one.\n\n## Where\n\nThe bar on Nile Street.\n\n## Price\n\nA bag is 95 EGP on the day.\n\n## To book\n\nReply to this email with your name and how many are coming.\n\nSee you,\nCopperleaf\n',
 'hr-gift-card-page.md':'# Give a good morning\n\n- It never goes out of date.\n- It works in the shop and online.\n- We wrap it for you.\n\n[Buy a gift card]\n\nFine print: cards from 200 EGP.\n',
};
export async function make() {
 await clean('tasks');
 const png=readFileSync(S+'/report/lab/measure/files/autumn-post-2.png').toString('base64');
 return door(`const tasks=${JSON.stringify(tasks)}, A=${JSON.stringify(A)}, files=${JSON.stringify(files)}; const board=fake.settings.kanban, ids=[];
 for(const [agent,title,body,summary,file,how] of tasks) { const profile=A[agent], folder='/opt/data/work/'+profile;
  const id=board.task({title,status:'running',assignee:profile,body}).id; board.run(id,{profile}); let said=summary;
  if(file) { const bytes=file.endsWith('.png')?new Uint8Array(Buffer.from('${png}','base64')):new TextEncoder().encode(files[file]); const type=file.endsWith('.png')?'image/png':'text/markdown';
   if(how==='attach') board.attach(id,{filename:file,body:bytes,content_type:type});
   else { const list=[...(fake.settings.files.get(folder)??[])].filter(one=>one.name!==file); list.push({name:file,size:bytes.length}); fake.settings.files.set(folder,list); fake.settings.fileBytes.set(folder+'/'+file,{body:bytes,type}); said+='\\n\\nMEDIA:/work/'+profile+'/'+file; } }
  board.requestReview(id,said); ids.push(id); }
 return ids;`);
}
export async function clean(what) {
 if(what!=='board') await door(`const board=fake.settings.kanban; const mine=new Set(board.tasks.filter(t=>String(t.title).startsWith('Hr ')).map(t=>t.id));
  for(const list of [board.tasks,board.events,board.comments,board.runs,board.attachments]) for(let i=list.length-1;i>=0;i--) if(mine.has(list[i].task_id??list[i].id)&&(list===board.tasks?mine.has(list[i].id):mine.has(list[i].task_id))) list.splice(i,1);
  for(const [folder,list] of fake.settings.files) fake.settings.files.set(folder,list.filter(one=>!String(one.name).startsWith('hr-')));
  for(const key of [...fake.settings.fileBytes.keys()]) if(key.split('/').at(-1).startsWith('hr-')) fake.settings.fileBytes.delete(key);
  return mine.size;`);
 if(what!=='tasks') sql(`begin; set local session_replication_role=replica;
  do $$ declare t record; begin
   for t in select table_name, bool_or(column_name='board_id') as b from information_schema.columns where table_schema='plan_board' and column_name in ('board_id','card_id') group by table_name order by 2, 1 loop
    if t.b then execute format('delete from plan_board.%I where board_id in (select id from plan_board.boards where name like %L)', t.table_name, 'Hr %');
    else execute format('delete from plan_board.%I where card_id in (select c.id from plan_board.cards c join plan_board.boards b on b.id=c.board_id where b.name like %L)', t.table_name, 'Hr %'); end if;
   end loop; end $$;
  delete from plan_board.boards where name like 'Hr %'; commit;`,'supabase_admin');
}
export function makeBoard() {
 const q=value=>`'${String(value).replaceAll("'","''")}'`;
 const board='a7000000-0000-4000-8000-000000000001', now=Date.now(), day=86400000, at=ms=>ms===null?'null':q(new Date(ms).toISOString());
 const lists=['Ideas','Writing','Design','Review','Published'].map((name,i)=>({id:`a7000000-0000-4000-8000-00000000001${i}`,name,i}));
 const cards=[
  // name, list, due (days from now), complete, description
  ['Hr Save-the-date post',4,-9,true,'Save the date: Saturday 17 October.'],
  ['Hr Supplier photos',4,-6,true,'Three photos from the farm.'],
  ['Hr Invite email',3,-3,false,'Final text:\n\nThe autumn roast is here: toffee, fig and a soft finish.\n\nSaturday 17 October, from ten to one, at the bar on Nile Street. A bag is 95 EGP on the day.\n\nReply with your name and how many are coming.'],
  ['Hr Window poster',2,-1,false,'Portrait, warm palette.'],
  ['Hr Reel script',1,2,false,'Seven cuts.'],
  ['Hr Menu insert',1,4,false,'One line with the price.'],
  ['Hr Thank-you message',0,9,false,'Sent the Monday after.'],
  ['Hr Partner café note',4,-2,true,'Sent to the café on Palm Street.'],
 ];
 const rows=cards.map(([name,list,due,complete,text],i)=>({id:`a7000000-0000-4000-8000-0000000001${String(i).padStart(2,'0')}`,name,list:lists[list].id,due:now+due*day,complete,text,i}));
 sql(`begin; set local session_replication_role=replica;
 insert into plan_board.boards(id,company_id,name,made_by,made_at,visibility,cards_numbered) values('${board}','${company}','Hr Tasting week','${who['Maya Chen']}',now()-interval '20 days','company',${rows.length});
 insert into plan_board.lists(id,company_id,board_id,name,position,created_by,created_at) values ${lists.map(l=>`('${l.id}','${company}','${board}',${q(l.name)},${(l.i+1)*1e12},'${who['Maya Chen']}',now()-interval '20 days')`).join(',')};
 insert into plan_board.cards(id,company_id,board_id,list_id,name,position,created_by,created_at,due_at,complete,description,number) values ${rows.map(c=>`('${c.id}','${company}','${board}','${c.list}',${q(c.name)},${(c.i+1)*1e9},'${who['Maya Chen']}',now()-interval '18 days',${at(c.due)},${c.complete},${q(c.text)},${c.i+1})`).join(',')};
 insert into plan_board.members(company_id,board_id,person_id,role,added_by) values ('${company}','${board}','${who['Maya Chen']}','admin','${who['Maya Chen']}'),('${company}','${board}','${who['Jonah Reed']}','member','${who['Maya Chen']}'),('${company}','${board}','${who['Theo Park']}','observer','${who['Maya Chen']}') on conflict do nothing;
 insert into plan_board.card_members(company_id,board_id,card_id,person_id,added_by,added_at) select '${company}','${board}',id,'${who['Layla Haddad']}','${who['Maya Chen']}',now() from plan_board.cards where board_id='${board}' and name in ('Hr Invite email','Hr Window poster','Hr Reel script');
 insert into plan_board.comments(company_id,board_id,card_id,person_id,body,made_at) values ('${company}','${board}','${rows[2].id}','${who['Layla Haddad']}','Hr waiting for the price to be confirmed.',now()-interval '2 days');
 commit;`,'supabase_admin');
 return {board,rows};
}
if(process.argv[1].endsWith('setup.mjs')) {
 const what=process.argv[2];
 if(what==='tasks') console.log(await make()); else if(what==='board') { await clean('board'); console.log(makeBoard().board); } else if(what==='clean') await clean(); else console.log('tasks | board | clean');
}
