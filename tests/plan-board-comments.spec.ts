import { test, expect, freshSeed, laneRowsAsync, laneRunAsync as query } from './fresh-seed';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { signIn } from './sign-in';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');
// The fixed number of comments a card's history gives at once (#1718), written here so a change of it fails this spec.
const commentsPage=50;

// #1376 (spec #1365 stories 50 to 52): a Plan card's comments, its history and watching. A Member comments on a card in
// Markdown, mentions the board's members, reacts with emoji, edits and deletes their own comment, links to it and
// replies to it; the card's history interleaves its comments with its other activity when Show details is on; a person
// watches a card and a list (and a board, from its menu), and an eye marks what they watch. First at the Add-on's HTTP interface through
// gtmworks's gate, for every role, then as people see it in the browser, in English.
const people={
 omar:'20000000-0000-0000-0000-000000000001', manager:'20000000-0000-0000-0000-000000000002', reviewer:'20000000-0000-0000-0000-000000000003',
 viewer:'20000000-0000-0000-0000-000000000004', multi:'20000000-0000-0000-0000-000000000005',
};
const frame='/c/pq-learning/plan', addon='/c/pq-learning/plan/addon';
const en=catalogues.en;
const fill=(said:string,...values:string[])=>said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{ freshSeed(testInfo); });

async function signedIn(browser:Browser,email:string,path=frame) {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 await signIn(page,email,path);
 return {context,page,request:page.request};
}
/** One call of the Add-on's API through the gate, as its page makes it. */
async function call(request:APIRequestContext,method:string,path:string,body?:unknown) {
 const answer=await request.fetch(`${addon}/api/${path}`,{method,headers:body===undefined?{}:{'content-type':'application/json'},data:body===undefined?undefined:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status(),body:read(text)};
}
/** An answer's JSON, or its text when it is none (the gate's missing page). */
function read(text:string) { try { return text?JSON.parse(text):null; } catch { return text; } }
const kinds=async (board:string)=>(await laneRowsAsync(`select kind from plan_board.activity where board_id='${board}' order by id`)).map(row=>row.kind as string);
const inside=(page:Page)=>page.frameLocator('iframe');
/** Writes comments on a card, oldest first, each its own second: enough of them to need more than one page (#1718). */
async function manyComments(board:string,card:string,count:number) {
 await query(`insert into plan_board.comments(company_id,board_id,card_id,person_id,body,made_at)
  select company_id,'${board}','${card}','${people.reviewer}','Comment '||n,now()-interval '1 day'+(n||' seconds')::interval
  from generate_series(1,${count}) n cross join plan_board.boards where id='${board}'`);
}

test('through the gate, comments are written, mentioned, reacted to, edited and deleted by whom the board lets, and watching is each person\'s own',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const member=await signedIn(browser,'manager@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 const viewer=await signedIn(browser,'viewer@example.com');
 const owner=await signedIn(browser,'omar@example.com');
 try {
  // A board made by a Contributor, its Admin, with a Member, an Observer and the Company's Viewer.
  const board=(await call(admin.request,'POST','boards',{name:'Comments'})).body.id as string;
  for(const [person,role] of [[people.manager,'member'],[people.multi,'observer'],[people.viewer,'observer']]) {
   expect((await call(admin.request,'POST',`boards/${board}/members`,{person,role})).status).toBe(201);
  }
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Brief'})).body.id as string;
  expect((await call(admin.request,'POST',`cards/${card}/members`,{person:people.manager})).status).toBe(200);
  // Its length is counted in characters, however its JSON is written: 16384 accented letters each sent as an escape (six
  // bytes each) are a comment, and one more is refused as too long, not as too large a request.
  const escaped=(text:string)=>JSON.stringify({body:text}).replace(/[\u0080-\uffff]/g,char=>`\\u${char.charCodeAt(0).toString(16).padStart(4,'0')}`);
  const sentAs=async(body:string)=>{ const answer=await member.request.fetch(`${addon}/api/cards/${card}/comments`,{method:'POST',headers:{'content-type':'application/json'},data:body}); return [answer.status(),answer.status()===201?null:(await answer.json()).error]; };
  expect(await sentAs(escaped('ő'.repeat(16384)))).toEqual([201,null]);
  expect(await sentAs(escaped('ő'.repeat(16385)))).toEqual([400,'commentTooLong']);
  const long=(await laneRowsAsync(`select id from plan_board.comments where card_id='${card}' and length(body)=16384`))[0].id as string;
  expect((await call(member.request,'DELETE',`comments/${long}`)).status).toBe(200);
  const before=(await kinds(board)).length;

  // A comment in Markdown that mentions a member of the board: kept as written, the mention by the person's id.
  const text=`**Draft** is ready, [@Marta](mention:${people.manager}) please look.\n- one\n- two`;
  const made=await call(admin.request,'POST',`cards/${card}/comments`,{body:`  ${text}  `});
  expect(made.status).toBe(201);
  expect(made.body).toMatchObject({card,body:text,editedAt:null,person:{id:people.reviewer,name:'Rita'},mentions:[{id:people.manager,name:'Marta'}],reactions:[]});
  const first=made.body.id as string;
  // The Member comments too.
  const second=(await call(member.request,'POST',`cards/${card}/comments`,{body:'Looking now'})).body.id as string;

  // Refused, leaving nothing written: an empty comment, one too long, a mention of someone not on the board (the
  // Company's Administrator, who is on no board here), an Observer's and a Viewer's comment, a comment on no card.
  const refusals:Array<[ReturnType<typeof call>,number,string|null]>=[
   [call(admin.request,'POST',`cards/${card}/comments`,{body:'   '}),400,'commentMissing'],
   [call(admin.request,'POST',`cards/${card}/comments`,{body:'x'.repeat(16385)}),400,'commentTooLong'],
   [call(admin.request,'POST',`cards/${card}/comments`,{body:`Hi [@Omar](mention:${people.omar})`}),400,'mentionInvalid'],
   [call(observer.request,'POST',`cards/${card}/comments`,{body:'May I?'}),403,'commentRefused'],
   [call(viewer.request,'POST',`cards/${card}/comments`,{body:'May I?'}),403,'readOnly'],
   [call(admin.request,'POST',`cards/${list}/comments`,{body:'Nowhere'}),404,'notFound'],
   // Another's comment is neither edited nor deleted, by a Member or an Admin of the board.
   [call(member.request,'PATCH',`comments/${first}`,{body:'Mine now'}),403,'notYourComment'],
   [call(member.request,'DELETE',`comments/${first}`),403,'notYourComment'],
   [call(admin.request,'DELETE',`comments/${second}`),403,'notYourComment'],
   // A Company Administrator may delete another's comment (#3703), and still edits none but their own.
   [call(owner.request,'PATCH',`comments/${second}`,{body:'Mine now'}),403,'notYourComment'],
   // A reaction not of the set (the quick eight and the editor's named emoji, #3703), and an Observer's.
   [call(member.request,'PUT',`comments/${first}/reactions`,{emoji:'🦖',on:true}),400,'emojiInvalid'],
   [call(member.request,'PUT',`comments/${first}/reactions`,{emoji:'A',on:true}),400,'emojiInvalid'],
   [call(observer.request,'PUT',`comments/${first}/reactions`,{emoji:'👍',on:true}),403,'commentRefused'],
  ];
  for(const [asked,status,reason] of refusals) {
   const answer=await asked;
   expect([answer.status,answer.body?.error??null]).toEqual([status,reason]);
  }
  expect((await kinds(board)).length).toBe(before+2);

  // Its author edits it: marked edited; the same text again writes nothing.
  const edited=await call(admin.request,'PATCH',`comments/${first}`,{body:`**Draft v2** is ready, [@Marta](mention:${people.manager}).`});
  expect(edited.status).toBe(200);
  expect(edited.body.editedAt).not.toBeNull();
  expect((await call(admin.request,'PATCH',`comments/${first}`,{body:`**Draft v2** is ready, [@Marta](mention:${people.manager}).`})).status).toBe(200);

  // Reactions: each emoji once per person, put on and taken off; taking off what is not on writes nothing.
  await call(member.request,'PUT',`comments/${first}/reactions`,{emoji:'👍',on:true});
  await call(member.request,'PUT',`comments/${first}/reactions`,{emoji:'👍',on:true});
  await call(admin.request,'PUT',`comments/${first}/reactions`,{emoji:'👍',on:true});
  await call(admin.request,'PUT',`comments/${first}/reactions`,{emoji:'🎉',on:true});
  await call(admin.request,'PUT',`comments/${first}/reactions`,{emoji:'🎉',on:false});
  // An emoji of the full grid is one of the set too (#3703).
  expect((await call(admin.request,'PUT',`comments/${first}/reactions`,{emoji:'🦄',on:true})).status).toBe(200);
  await call(admin.request,'PUT',`comments/${first}/reactions`,{emoji:'🦄',on:false});
  const reacted=await call(member.request,'PUT',`comments/${first}/reactions`,{emoji:'❤️',on:false});
  expect(reacted.body.reactions).toEqual([{emoji:'👍',people:[{id:people.manager,name:'Marta',photo:false},{id:people.reviewer,name:'Rita',photo:false}]}]);

  // Watching: anyone signed in who reads the board, an Observer and the Company's Viewer among them, for themselves.
  expect((await call(observer.request,'PUT',`cards/${card}/watch`,{watching:true})).body).toEqual({id:card,watching:true});
  expect((await call(viewer.request,'PUT',`boards/${board}/watch`,{watching:true})).body).toEqual({id:board,watching:true});
  expect((await call(viewer.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);
  expect((await call(viewer.request,'PUT',`cards/${card}/watch`,{watching:false})).status).toBe(200);
  expect((await call(viewer.request,'PUT',`cards/${card}/watch`,{watching:'yes'})).status).toBe(400);
  const seenBy=async(request:APIRequestContext)=>{ const read=(await call(request,'GET',`boards/${board}`)).body; return [read.you.watching,read.lists[0].cards[0].watching,read.you.mayComment]; };
  expect(await seenBy(observer.request)).toEqual([false,true,false]);
  expect(await seenBy(viewer.request)).toEqual([true,false,false]);
  expect(await seenBy(admin.request)).toEqual([false,false,true]);
  expect(await seenBy(member.request)).toEqual([false,false,true]);
  expect((await call(admin.request,'GET',`boards/${board}`)).body.members).toEqual([people.reviewer,people.manager,people.multi,people.viewer]);

  // The card's history, read by whoever reads the board: its comments newest first with their reactions, and its other
  // activity, without its comments' and its watchers' entries.
  const history=(await call(observer.request,'GET',`cards/${card}/history`)).body;
  expect(history.comments.map((one:{id:string})=>one.id)).toEqual([second,first]);
  expect(history.comments[1]).toMatchObject({body:`**Draft v2** is ready, [@Marta](mention:${people.manager}).`,reactions:[{emoji:'👍'}]});
  expect(history.activity.map((entry:{kind:string})=>entry.kind)).toEqual(['card.member_added','card.created']);
  // Every comment, edit, reaction and watch is an entry of the board's activity, naming the comment alone: none of its text.
  const entries=(await laneRowsAsync(`select kind,after,before from plan_board.activity where board_id='${board}' order by id offset ${before}`)) as Array<{kind:string,after:Record<string,unknown>|null,before:Record<string,unknown>|null}>;
  expect(entries.map(entry=>entry.kind)).toEqual(['comment.added','comment.added','comment.edited','comment.reacted','comment.reacted','comment.reacted',
   'comment.unreacted','comment.reacted','comment.unreacted','card.watched','board.watched','card.watched','card.unwatched']);
  expect(entries[0].after).toEqual({comment:first});
  expect(JSON.stringify(entries)).not.toContain('Draft');

  // A reminder of the card's due date is recorded for its members and then those who watch it.
  const due=new Date(Date.now()+60_000).toISOString();
  expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due,repeat:null,reminder:5}})).status).toBe(200);
  await expect.poll(async ()=>(await laneRowsAsync(`select people,watchers from plan_board.reminders where card_id='${card}'`)),{timeout:15000})
   .toEqual([{people:[people.manager],watchers:[people.multi]}]);
  // Who watches is each person's own: its watcher reads themselves among those reminded, another reader only its members.
  expect((await call(observer.request,'GET',`cards/${card}/reminders`)).body).toEqual([expect.objectContaining({due,people:[people.manager,people.multi]})]);
  expect((await call(admin.request,'GET',`cards/${card}/reminders`)).body).toEqual([expect.objectContaining({due,people:[people.manager]})]);

  // Its author deletes it, with its reactions: nothing of it is left.
  expect((await call(admin.request,'DELETE',`comments/${first}`)).status).toBe(200);
  expect((await laneRowsAsync(`select (select count(*) from plan_board.comments where id='${first}')::int as comments,(select count(*) from plan_board.comment_reactions where comment_id='${first}')::int as reactions`)))
   .toEqual([{comments:0,reactions:0}]);
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.comments.map((one:{id:string})=>one.id)).toEqual([second]);
  expect((await call(admin.request,'PATCH',`comments/${first}`,{body:'Back?'})).status).toBe(404);

  // A reaction on the comment left stays (the next test reads it from the database).
  expect((await call(admin.request,'PUT',`comments/${second}/reactions`,{emoji:'👀',on:true})).status).toBe(200);
  // A comment follows its card to another board of the Company with its list (#1380).
  const other=(await call(admin.request,'POST','boards',{name:'Elsewhere',visibility:'private'})).body.id as string;
  expect((await call(admin.request,'PATCH',`lists/${list}`,{board:other,position:65536})).status).toBe(200);
  expect((await laneRowsAsync(`select board_id from plan_board.comments where id='${second}'`))).toEqual([{board_id:other}]);
  expect((await call(member.request,'GET',`cards/${card}/history`)).status).toBe(404);
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.comments.map((one:{id:string})=>one.id)).toEqual([second]);
  // Its watcher, the Observer, is not on the private board it is now on, nor is its member (#1663): a reminder of its
  // next due date is neither's. The board's Admin, who reads it, watches it too and is reminded.
  expect((await laneRowsAsync(`select person_id from plan_board.card_watchers where card_id='${card}'`))).toEqual([{person_id:people.multi}]);
  expect((await call(admin.request,'PUT',`cards/${card}/watch`,{watching:true})).status).toBe(200);
  const later=new Date(Date.now()+120_000).toISOString();
  expect((await call(admin.request,'PATCH',`cards/${card}`,{dates:{start:null,due:later,repeat:null,reminder:5}})).status).toBe(200);
  await expect.poll(async ()=>(await laneRowsAsync(`select people,watchers from plan_board.reminders where card_id='${card}' and due_at='${later}'`)),{timeout:15000})
   .toEqual([{people:[],watchers:[people.reviewer]}]);
  // A Company Administrator deletes another's comment (#3703, design-reference-layout round 8).
  const third=(await call(admin.request,'POST',`cards/${card}/comments`,{body:'Theirs to delete'})).body.id as string;
  expect((await call(owner.request,'DELETE',`comments/${third}`)).body).toEqual({id:third});
  expect((await call(admin.request,'GET',`cards/${card}/history`)).body.comments.map((one:{id:string})=>one.id)).toEqual([second]);
 } finally { for(const one of [admin,member,observer,viewer,owner]) await one.context.close(); }
});

test('a card\'s history gives its comments a page at a time, newest first, with a cursor for the older ones (#1718)',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Comments in pages'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Many comments'})).body.id as string;
  const count=commentsPage+7;
  await manyComments(board,card,count);
  // A read gives the newest comments, at most a page of them, and a cursor for the older ones.
  const first=(await call(admin.request,'GET',`cards/${card}/history`)).body;
  const bodies=(read:{comments:Array<{body:string}>})=>read.comments.map(one=>one.body);
  expect(bodies(first)).toEqual(Array.from({length:commentsPage},(_,at)=>`Comment ${count-at}`));
  expect(first.cursor).toEqual(expect.any(String));
  // The cursor reads the comments older than the last of the page, oldest last, and says none is left.
  const older=(await call(admin.request,'GET',`cards/${card}/history?before=${encodeURIComponent(first.cursor)}`)).body;
  expect(bodies(older)).toEqual(['Comment 7','Comment 6','Comment 5','Comment 4','Comment 3','Comment 2','Comment 1']);
  expect(older.cursor).toBeNull();
  // One page alone says there are no older ones, and what is no cursor is the first page.
  const small=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'One page of comments'})).body.id as string;
  await manyComments(board,small,commentsPage);
  expect((await call(admin.request,'GET',`cards/${small}/history`)).body).toMatchObject({cursor:null});
  expect(bodies((await call(admin.request,'GET',`cards/${card}/history?before=nonsense`)).body)).toEqual(bodies(first));
 } finally { await admin.context.close(); }
});

test('a card\'s history gives its other activity a page at a time too, to the card\'s making',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'A long history'})).body.id as string;
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Moved all year'})).body.id as string;
  await query(`insert into plan_board.activity(company_id,board_id,list_id,card_id,person_id,at,kind,before,after) select company_id,board_id,list_id,card_id,person_id,at+n*interval '1 second','card.renamed',jsonb_build_object('name','Name '||n),jsonb_build_object('name','Name '||n+1) from plan_board.activity,generate_series(1,205) n where card_id='${card}' and kind='card.created'`);
  await admin.page.goto(`${frame}/c/${card}`);
  const open=admin.page.frameLocator('iframe').getByRole('dialog');
  await open.getByRole('button',{name:en.showDetails}).click();
  const made=open.getByText(fill(en.historyCreated,'Ideas'),{exact:false});
  await expect(open.locator('.history-item')).toHaveCount(200);
  await expect(made).toHaveCount(0);
  await open.getByRole('button',{name:en.loadOlderActivity}).click();
  await expect(open.locator('.history-item')).toHaveCount(206);
  await expect(made).toBeVisible();
  await expect(open.getByRole('button',{name:en.loadOlderActivity})).toHaveCount(0);
 } finally { await admin.context.close(); }
});

test('the database keeps each Company to its own comments, reactions and watchers (row-level security)',async()=>{
 const pq='10000000-0000-0000-0000-000000000001', alder='10000000-0000-0000-0000-000000000003';
 /** One statement as the Add-on's own role, in a transaction that names a Company (or none). */
 const asAddon=async(company:string|null,sql:string)=>(await query(`begin; set local role plan_board;${company?` select set_config('plan_board.company','${company}',true);`:''}\n${sql};\nrollback;`)).split('\n').at(-1);
 const seen=`select (select count(*) from plan_board.comments)||'/'||(select count(*) from plan_board.comment_reactions)||'/'||(select count(*) from plan_board.card_watchers)||'/'||(select count(*) from plan_board.board_watchers)`;
 // The first test left this Company a comment with a reaction, a card watched and a board watched.
 expect((await asAddon(pq,seen))).toMatch(/^[1-9]\d*\/[1-9]\d*\/[1-9]\d*\/[1-9]\d*$/);
 expect((await asAddon(alder,seen))).toBe('0/0/0/0');
 expect((await asAddon(null,seen))).toBe('0/0/0/0');
 const [row]=(await laneRowsAsync('select board_id,card_id,person_id from plan_board.comments limit 1')) as Array<{board_id:string,card_id:string,person_id:string}>;
 await expect(asAddon(alder,`insert into plan_board.comments(company_id,board_id,card_id,person_id,body) values ('${pq}','${row.board_id}','${row.card_id}','${row.person_id}','Theirs')`)).rejects.toThrow(/row-level security/);
});

const t=en;
test(`a Member comments, mentions, reacts, replies, edits, deletes and links to a comment, sees the card's details, and watches a card and a list`,async({browser})=>{
 const author=await signedIn(browser,'reviewer@example.com');
 const reader=await signedIn(browser,'manager@example.com');
 await author.context.grantPermissions(['clipboard-read','clipboard-write']);
 try {
  const board=(await call(author.request,'POST','boards',{name:`Comments en`})).body.id as string;
  expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const ideas=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(author.request,'POST',`lists/${ideas}/cards`,{name:'Launch post'})).body.id as string;
  await call(author.request,'POST',`lists/${ideas}/cards`,{name:'Next up'});
  await call(author.request,'POST',`cards/${card}/members`,{person:people.reviewer});

  // Both open the card at its address.
  for(const one of [author,reader]) await one.page.goto(`${frame}/c/${card}`);
  const mine=inside(author.page), theirs=inside(reader.page);
  await expect(mine.locator('html')).toHaveAttribute('lang','en');
  const open=mine.getByRole('dialog',{name:'Launch post'}), seen=theirs.getByRole('dialog',{name:'Launch post'});
  await expect(open.getByRole('heading',{name:t.commentsActivity})).toBeVisible();
  await expect(open.getByText(t.noComments)).toBeVisible();

  // A comment with bold from the formatting bar and a mention picked from the people @ offers, saved with Ctrl+Enter.
  // The composer is a box that opens on its button (#2355).
  await open.getByRole('button',{name:t.writeComment}).click();
  const box=open.getByRole('textbox',{name:t.writeComment});
  await box.click();
  await open.getByRole('button',{name:t.bold}).click();
  await author.page.keyboard.type('Draft');
  await box.press('End');
  await author.page.keyboard.type(' is ready @Mart');
  const offered=open.getByRole('listbox',{name:t.mentionSomeone});
  await expect(offered.getByRole('option',{name:'Marta'})).toBeVisible();
  await box.press('Enter');
  await expect(box).toHaveValue('**Draft** is ready @Marta ');
  await author.page.keyboard.type('please look');
  await box.press('Control+Enter');
  // Sent, its box closes to the button and the card has the keyboard, so J and K go through the list at once (#5455).
  await expect(box).toHaveCount(0);
  await expect(open).toBeFocused();
  await author.page.keyboard.press('j');
  await expect(mine.getByRole('dialog',{name:'Next up'})).toBeVisible();
  await author.page.keyboard.press('k');
  await expect(open).toBeVisible();
  // The next comment is one press away, in an empty box; Escape from it gives the card the keyboard again.
  await open.getByRole('button',{name:t.writeComment}).click();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await author.page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(open).toBeFocused();
  const comment=open.locator('.history-item.comment').first();
  await expect(comment.locator('strong')).toHaveText('Draft');
  await expect(comment.locator('.mention')).toHaveText('@Marta');
  const stored=(await laneRowsAsync(`select id,body from plan_board.comments where card_id='${card}'`)) as Array<{id:string,body:string}>;
  expect(stored).toEqual([{id:expect.any(String),body:`**Draft** is ready [@Marta](mention:${people.manager}) please look`}]);
  const id=stored[0].id;

  // It reaches the Member's open card as it happens; they react to it from the picker, and the author sees the count.
  const theirComment=seen.locator(`[data-comment="${id}"]`);
  await expect(theirComment.locator('.mention')).toHaveText('@Marta');
  await theirComment.getByRole('button',{name:t.addReaction}).click();
  await theirComment.getByRole('button',{name:'👍'}).click();
  await expect(theirComment.getByRole('button',{name:fill(t.reactionLabel,'👍','1','Marta')})).toHaveAttribute('aria-pressed','true');
  await expect(open.locator(`[data-comment="${id}"]`).getByRole('button',{name:fill(t.reactionLabel,'👍','1','Marta')})).toHaveAttribute('aria-pressed','false');
  // Between the comment and the reply, the card changes: its activity goes between them with Show details.
  expect((await call(author.request,'POST',`cards/${card}/members`,{person:people.manager})).status).toBe(200);
  // They reply: the box opens mentioning the comment's author.
  await theirComment.getByRole('button',{name:t.reply}).click();
  const theirBox=seen.getByRole('textbox',{name:t.writeComment});
  await expect(theirBox).toBeFocused();
  await expect(theirBox).toHaveValue('@Rita ');
  await reader.page.keyboard.type('on it');
  await seen.getByRole('button',{name:t.postComment,exact:true}).click();
  // Sent by a press of Comment, which is disabled while it sends, the card has the keyboard too.
  await expect(theirBox).toHaveCount(0);
  await expect(seen).toBeFocused();
  await expect(open.locator('.history-item.comment').first().locator('.mention')).toHaveText('@Rita');
  expect((await laneRowsAsync(`select body from plan_board.comments where card_id='${card}' and person_id='${people.manager}'`))).toEqual([{body:`[@Rita](mention:${people.reviewer}) on it`}]);
  // Another's comment offers neither Edit nor Delete.
  await expect(open.locator('.history-item.comment').first().getByRole('button',{name:t.edit,exact:true})).toHaveCount(0);

  // The author edits their own: marked edited, for both.
  const ownComment=open.locator(`[data-comment="${id}"]`);
  await ownComment.getByRole('button',{name:t.edit,exact:true}).click();
  const editing=ownComment.getByRole('textbox',{name:t.editComment});
  await expect(editing).toHaveValue('**Draft** is ready @Marta please look');
  await editing.fill('**Draft v2** is ready @Marta please look');
  await ownComment.getByRole('button',{name:t.save}).click();
  await expect(ownComment.locator('strong')).toHaveText('Draft v2');
  await expect(ownComment.getByText(`(${t.edited})`)).toBeVisible();
  await expect(theirComment.locator('strong')).toHaveText('Draft v2');
  expect((await laneRowsAsync(`select body from plan_board.comments where id='${id}'`))).toEqual([{body:`**Draft v2** is ready [@Marta](mention:${people.manager}) please look`}]);

  // Show details puts the card's other activity between the comments, newest first.
  await open.getByRole('button',{name:t.showDetails}).click();
  await expect(open.getByRole('button',{name:t.hideDetails})).toHaveAttribute('aria-pressed','true');
  const items=open.locator('.history-items > li');
  await expect(items).toHaveCount(5);
  await expect(items.nth(0)).toHaveAttribute('data-comment',/.+/);
  await expect(items.nth(1)).toContainText(fill(t.historyMemberAdded,'Marta'));
  await expect(items.nth(2)).toHaveAttribute('data-comment',id);
  await expect(items.nth(3)).toContainText(t.historyJoined);
  await expect(items.nth(4)).toContainText(fill(t.historyCreated,'Ideas'));
  await open.getByRole('button',{name:t.hideDetails}).click();
  await expect(items).toHaveCount(2);

  // A link to the comment: copied as gtmworks's own address, and opened, the card opens at that comment.
  await ownComment.getByRole('button',{name:t.copyCommentLink}).click();
  const clipboard=()=>author.page.evaluate(()=>navigator.clipboard.readText());
  await expect.poll(clipboard).toBe(`${new URL(author.page.url()).origin}${frame}/c/${card}?comment=${id}`);
  const link=await clipboard();
  const visitor=await reader.context.newPage();
  await visitor.goto(link);
  const linked=inside(visitor).locator(`[data-comment="${id}"]`);
  await expect(linked).toHaveClass(/linked/);
  await expect(linked).toBeInViewport();
  await expect(visitor).toHaveURL(link);
  // On a card opened from a filtered board, the comment's time is a place on the page as it is: the filter stays, and the
  // page inside is the same document (#5009).
  await visitor.goto(`${frame}/c/${card}?filter=keyword:launch`);
  const time=linked.locator('a.time');
  await expect(time).toBeVisible();
  await expect(visitor).toHaveURL(url=>url.searchParams.get('filter')==='keyword:launch');
  await inside(visitor).locator('html').evaluate(page=>page.setAttribute('data-kept','yes'));
  await time.click();
  await expect(linked).toHaveClass(/linked/);
  await expect(visitor).toHaveURL(url=>url.searchParams.get('comment')===id&&url.searchParams.get('filter')==='keyword:launch');
  await expect(inside(visitor).locator('html')).toHaveAttribute('data-kept','yes');
  await visitor.close();

  // The author deletes their own, once they confirm; it goes for both.
  await ownComment.getByRole('button',{name:t.delete,exact:true}).click();
  await expect(ownComment.getByText(t.deleteCommentSaid)).toBeVisible();
  await ownComment.getByRole('button',{name:t.deleteComment}).click();
  await expect(open.locator(`[data-comment="${id}"]`)).toHaveCount(0);
  await expect(seen.locator(`[data-comment="${id}"]`)).toHaveCount(0);
  expect((await laneRowsAsync(`select count(*)::int as n from plan_board.comments where id='${id}'`))).toEqual([{n:0}]);

  // Watching: the card from Add's menu, marked on it and on its front; a list from its menu (the board is watched from its menu, #1381).
  await open.getByRole('button',{name:t.cardAdd,exact:true}).click();
  await open.getByRole('button',{name:t.watch,exact:true}).click();
  await expect(open.getByRole('button',{name:`◉ ${t.watchingButton}`})).toHaveAttribute('aria-pressed','true');
  await expect(open.getByText(t.watchingCard)).toBeVisible();
  // Closed once the watching is kept and has come back on the socket, so the card is not drawn again under the press.
  await expect.poll(async ()=>(await laneRowsAsync(`select count(*)::int as n from plan_board.card_watchers where card_id='${card}'`))).toEqual([{n:1}]);
  await open.getByRole('button',{name:t.closeCard}).click();
  await expect(open).toHaveCount(0);
  await expect(mine.locator(`li.card[data-card="${card}"] .watching-mark`)).toHaveAttribute('aria-label',t.watchingCard);
  await mine.getByRole('button',{name:fill(t.listActions,'Ideas')}).click();
  await mine.getByRole('menuitemcheckbox',{name:t.watchList}).click();
  await expect(mine.locator(`[data-list="${ideas}"]`).getByRole('img',{name:t.watching,exact:true})).toBeVisible();
  // The Member watches none of them.
  await expect(theirs.locator(`li.card[data-card="${card}"] .watching-mark`)).toHaveCount(0);
  // Kept after a reload.
  await author.page.reload();
  await expect(mine.locator(`li.card[data-card="${card}"] .watching-mark`)).toBeVisible();
  await expect(mine.locator(`[data-list="${ideas}"]`).getByRole('img',{name:t.watching,exact:true})).toBeVisible();
  expect((await laneRowsAsync(`select (select count(*) from plan_board.card_watchers where card_id='${card}')::int as cards,(select count(*) from plan_board.list_watchers where list_id='${ideas}')::int as lists`)))
   .toEqual([{cards:1,lists:1}]);

  // A card with more comments than a page shows its newest, and offers the older ones a page at a time (#1718).
  await manyComments(board,card,commentsPage+7);
  const total=(await laneRowsAsync(`select count(*)::int as n from plan_board.comments where card_id='${card}'`))[0].n as number;
  await author.page.goto(`${frame}/c/${card}`);
  const many=inside(author.page).getByRole('dialog',{name:'Launch post'});
  const page1=many.locator('.history-item.comment');
  await expect(page1).toHaveCount(commentsPage);
  const more=many.getByRole('button',{name:t.loadOlderComments});
  await expect(more).toBeVisible();
  await more.click();
  await expect(page1).toHaveCount(total);
  await expect(more).toHaveCount(0);
  // A change to the card keeps those older comments below the newest page (#1718).
  await call(author.request,'POST',`cards/${card}/comments`,{body:'A newer comment'});
  await expect(page1).toHaveCount(total+1);
  // A link to a comment older than the first page opens the card at it too, reading the pages until it is in.
  const oldest=(await laneRowsAsync(`select id from plan_board.comments where card_id='${card}' order by made_at limit 1`))[0].id;
  const deepLink=await author.context.newPage();
  // As a comment was linked to before #5006, in emails already sent.
  await deepLink.goto(`${frame}/c/${card}#comment-${oldest}`);
  const atComment=inside(deepLink).locator(`[data-comment="${oldest}"]`);
  await expect(atComment).toHaveClass(/linked/);
  await expect(atComment).toBeInViewport();
  await expect(deepLink).toHaveURL(`${frame}/c/${card}?comment=${oldest}`);
  await deepLink.close();
  // Its link as the board copies it, opened signed out (from an email, on a phone whose session ended), is at the comment
  // once signed in, and so is a reload (#5006).
  await many.locator(`[data-comment="${oldest}"]`).getByRole('button',{name:t.copyCommentLink}).click();
  await expect.poll(clipboard).toContain(oldest);
  const {pathname,search,hash}=new URL(await clipboard());
  const signedOut=await signedIn(browser,'manager@example.com',`${pathname}${search}${hash}`);
  try {
   const reached=inside(signedOut.page).locator(`[data-comment="${oldest}"]`);
   await expect(reached).toHaveClass(/linked/);
   await expect(reached).toBeInViewport();
   await signedOut.page.reload();
   await expect(reached).toBeInViewport();
  } finally { await signedOut.context.close(); }
  await author.page.screenshot({path:test.info().outputPath(`plan-board-comments-en.png`)});
 } finally { await author.context.close(); await reader.context.close(); }
});

test('the @ list open in a comment or a description stays open, on the line chosen, as the card is drawn again under it, and closes when the person leaves the box (#5482)',async({browser})=>{
 const member=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(member.request,'POST','boards',{name:'Open lists'})).body.id as string;
  const list=(await call(member.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(member.request,'POST',`lists/${list}/cards`,{name:'Launch post'})).body.id as string;
  expect((await call(member.request,'POST',`cards/${card}/comments`,{body:'First thought'})).status).toBe(201);
  // The card's history is answered once an @ is typed, as on a slow network.
  let release=()=>{};
  const typed=new Promise<void>(go=>{ release=go; });
  await member.page.route(`**/api/cards/${card}/history`,async route=>{ await typed; await route.continue(); });
  await member.page.goto(`${frame}/c/${card}`);
  const open=inside(member.page).getByRole('dialog',{name:'Launch post'});
  await open.getByRole('button',{name:en.writeComment}).click();
  const box=open.locator('.comment-input'), options=open.getByRole('listbox',{name:en.mentionSomeone}).getByRole('option');
  await box.pressSequentially('@');
  await expect(options.last()).toHaveText(en.mentionNotOnBoard);
  await box.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected','true');
  release();
  await expect(open.locator('.comment-text')).toHaveText('First thought');
  await expect(box).toBeFocused();
  await expect(options.last()).toHaveAttribute('aria-selected','true');
  // The whole card drawn again, by a change made elsewhere that puts more above the box: the box stands where it stood.
  await member.page.setViewportSize({width:1280,height:700});
  await options.last().scrollIntoViewIfNeeded();
  await expect(options.last()).toBeInViewport({ratio:1});
  const stood=(await box.boundingBox())!.y;
  expect((await call(member.request,'POST',`cards/${card}/checklists`,{name:'Before launch'})).status).toBe(201);
  await expect(open.getByText('Before launch')).toBeAttached();
  await expect(options.last()).toBeInViewport({ratio:1});
  expect(Math.abs((await box.boundingBox())!.y-stood)).toBeLessThanOrEqual(1);
  await expect(box).toBeFocused();
  await expect(options.last()).toHaveAttribute('aria-selected','true');
  // Left for another control, the list closes.
  await open.getByRole('button',{name:en.showDetails}).focus();
  await expect(options).toHaveCount(0);

  await open.getByRole('button',{name:en.addDescription}).click();
  const description=open.locator('.description-input'), named=open.getByRole('listbox',{name:en.boardMembers}).getByRole('option');
  await description.pressSequentially('@');
  await expect(named.first()).toHaveAttribute('aria-selected','true');
  await description.press('ArrowDown');
  await expect(named.nth(1)).toHaveAttribute('aria-selected','true');
  // Scrolled away from the list, the card stays where the person put it.
  await member.page.setViewportSize({width:1280,height:420});
  const scrolled=()=>open.evaluate(card=>[card,...card.querySelectorAll('.card-body,.card-main')].map(one=>Math.round(one.scrollTop)));
  await open.evaluate(card=>{ for(const one of [card,...card.querySelectorAll('.card-body,.card-main')]) one.scrollTop=one.scrollHeight; });
  const away=await scrolled();
  expect(Math.max(...away)).toBeGreaterThan(0);
  await expect(named.nth(1)).not.toBeInViewport();
  expect((await call(member.request,'PATCH',`cards/${card}`,{complete:true})).status).toBe(200);
  await expect(open.locator('[data-focus="done"]')).toHaveAttribute('aria-checked','true');
  expect(await scrolled()).toEqual(away);
  await expect(description).toBeFocused();
  await expect(named.nth(1)).toHaveAttribute('aria-selected','true');
  await description.press('ArrowUp');
  const chosen=await named.first().locator('bdi').innerText();
  await description.press('Enter');
  await expect(description).toHaveValue(new RegExp(`^\\[@${chosen}\\]\\(mention:[0-9a-f-]+\\) $`));
 } finally { await member.context.close(); }
});

test('an Observer reads a card\'s comments and watches it, and is offered no box to comment in',async({browser})=>{
 const admin=await signedIn(browser,'reviewer@example.com');
 const observer=await signedIn(browser,'multi@example.com');
 try {
  const board=(await call(admin.request,'POST','boards',{name:'Observed'})).body.id as string;
  await call(admin.request,'POST',`boards/${board}/members`,{person:people.multi,role:'observer'});
  const list=(await call(admin.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(admin.request,'POST',`lists/${list}/cards`,{name:'Read me'})).body.id as string;
  await call(admin.request,'POST',`cards/${card}/comments`,{body:'Visible to _all_ who read the board'});
  await observer.page.goto(`${frame}/c/${card}`);
  const open=inside(observer.page).getByRole('dialog',{name:'Read me'});
  await expect(open.locator('.comment-text em')).toHaveText('all');
  await expect(open.getByRole('textbox',{name:en.writeComment})).toHaveCount(0);
  // Where the box would be, the next step (#3702, CRITIQUE Fix 10): an Admin makes an Observer a member from Share.
  await expect(open.getByText(en.nextAskComment)).toBeVisible();
  await expect(open.getByRole('button',{name:en.reply})).toHaveCount(0);
  await open.getByRole('button',{name:en.watch,exact:true}).click();
  await expect(open.getByRole('button',{name:`◉ ${en.watchingButton}`})).toHaveAttribute('aria-pressed','true');
  await expect.poll(async ()=>(await laneRowsAsync(`select person_id from plan_board.card_watchers where card_id='${card}'`))).toEqual([{person_id:people.multi}]);
 } finally { await admin.context.close(); await observer.context.close(); }
});

// #2455: a comment or a description mentions a Plan card or a board, kept by its id and never by its title, offered and
// opened only where its reader reads it; it starts no Run and notifies no one.
test('through the gate, a card or board mention is kept with no title, written only by one who reads it, and named only to a reader who reads it (#2455)',async({browser})=>{
 const author=await signedIn(browser,'reviewer@example.com');
 const reader=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(author.request,'POST','boards',{name:'Mentions'})).body.id as string;
  expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Talking'})).body.id as string;
  const shown=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Launch plan'})).body.id as string;
  const secret=(await call(author.request,'POST','boards',{name:'Secret plans',visibility:'private'})).body.id as string;
  const secretList=(await call(author.request,'POST',`boards/${secret}/lists`,{name:'Hidden'})).body.id as string;
  const hidden=(await call(author.request,'POST',`lists/${secretList}/cards`,{name:'Merger'})).body.id as string;
  const mentionsBefore=(await laneRowsAsync('select count(*)::int as n from public.plan_board_mentions'))[0].n;
  const notesBefore=(await laneRowsAsync('select count(*)::int as n from plan_board.notifications'))[0].n;

  // Written with titles, kept with none.
  const said=`See [@Launch plan](card:${shown}), [@Merger](card:${hidden}) and [@Secret plans](board:${secret})`;
  const made=await call(author.request,'POST',`cards/${card}/comments`,{body:said});
  expect(made.status).toBe(201);
  const kept=`See [@card](card:${shown}), [@card](card:${hidden}) and [@board](board:${secret})`;
  expect(made.body.body).toBe(kept);
  expect((await laneRowsAsync(`select body from plan_board.comments where id='${made.body.id}'`))).toEqual([{body:kept}]);
  // The reader who is not on the private board may not mention its card or the board, nor a card of no board at all.
  for(const body of [`[@x](card:${hidden})`,`[@x](board:${secret})`,'[@x](card:72000000-0000-4000-8000-000000000999)'])
   expect(await call(reader.request,'POST',`cards/${card}/comments`,{body})).toEqual({status:400,body:{error:'mentionLinkInvalid'}});
  // Each is named to its reader alone: the author reads all three, the Member the open card only.
  const ask=`mentioned?cards=${shown},${hidden}&boards=${secret},${board}`;
  expect((await call(author.request,'GET',ask)).body).toEqual({cards:[{id:shown,name:'Launch plan',board:{id:board,name:'Mentions'}},{id:hidden,name:'Merger',board:{id:secret,name:'Secret plans'}}].sort((one,other)=>one.id<other.id?-1:1),
   boards:[{id:board,name:'Mentions'},{id:secret,name:'Secret plans'}].sort((one,other)=>one.id<other.id?-1:1)});
  expect((await call(reader.request,'GET',ask)).body).toEqual({cards:[{id:shown,name:'Launch plan',board:{id:board,name:'Mentions'}}],boards:[{id:board,name:'Mentions'}]});
  // The history the Member reads holds no title of what they may not read.
  expect(JSON.stringify((await call(reader.request,'GET',`cards/${card}/history`)).body)).not.toMatch(/Merger|Secret plans/);
  // An edit keeps a mention it had though its writer no longer reads it; a description is kept the same way.
  expect((await call(reader.request,'POST',`cards/${card}/comments`,{body:`Also [@Launch plan](card:${shown})`})).body.body).toBe(`Also [@card](card:${shown})`);
  expect((await call(author.request,'PATCH',`cards/${card}`,{description:`Read [@Merger](card:${hidden}) first`})).body.description).toBe(`Read [@card](card:${hidden}) first`);
  expect((await call(reader.request,'PATCH',`cards/${card}`,{description:`Read [@card](card:${hidden}) first, then [@Launch plan](card:${shown})`})).body.description).toBe(`Read [@card](card:${hidden}) first, then [@card](card:${shown})`);
  expect(await call(reader.request,'PATCH',`cards/${card}`,{description:`[@x](board:${secret})`})).toEqual({status:400,body:{error:'mentionLinkInvalid'}});
  // Archived, it is named to nobody.
  await call(author.request,'PATCH',`cards/${shown}`,{archived:true});
  expect((await call(author.request,'GET',`mentioned?cards=${shown}`)).body).toEqual({cards:[],boards:[]});
  expect((await call(author.request,'GET','mentioned?cards=nope')).body).toEqual({error:'mentionLinkInvalid'});
  // No Run, no notification.
  expect((await laneRowsAsync('select count(*)::int as n from public.plan_board_mentions'))[0].n).toBe(mentionsBefore);
  expect((await laneRowsAsync('select count(*)::int as n from plan_board.notifications'))[0].n).toBe(notesBefore);
 } finally { await Promise.all([author.context.close(),reader.context.close()]); }
});

test(`a Member mentions a card and a board in a comment and in a description, each opening it, and a reader who may not see one reads no title (#2455)`,async({browser})=>{
 test.setTimeout(150_000);
 const author=await signedIn(browser,'reviewer@example.com');
 const reader=await signedIn(browser,'manager@example.com');
 try {
  const board=(await call(author.request,'POST','boards',{name:`Mentions en`})).body.id as string;
  expect((await call(author.request,'POST',`boards/${board}/members`,{person:people.manager,role:'member'})).status).toBe(201);
  const list=(await call(author.request,'POST',`boards/${board}/lists`,{name:'Ideas'})).body.id as string;
  const card=(await call(author.request,'POST',`lists/${list}/cards`,{name:'Talking'})).body.id as string;
  const target=(await call(author.request,'POST',`lists/${list}/cards`,{name:`Zebra launch en`})).body.id as string;
  const secret=(await call(author.request,'POST','boards',{name:`Zebra secrets en`,visibility:'private'})).body.id as string;
  // Newer cards that hold the words in their text alone, more than one search gives, leave the card named by them its place.
  await query(`insert into plan_board.cards(company_id,board_id,list_id,name,description,position,created_by,created_at) select company_id,board_id,list_id,'Note '||n,'For the Zebra launch and the Zebra secrets',position+n*1024,created_by,created_at+interval '1 minute' from plan_board.cards,generate_series(1,25) n where id='${target}'`);
  await author.page.goto(`${frame}/c/${card}`);
  const open=inside(author.page).getByRole('dialog',{name:'Talking'});
  await expect(open.getByRole('heading',{name:t.commentsActivity})).toBeVisible();

  // The comment box's @ offers the card and the board beside the people, and keeps each picked.
  await open.getByRole('button',{name:t.writeComment}).click();
  const box=open.getByRole('textbox',{name:t.writeComment});
  await box.click();
  await author.page.keyboard.type('Read @Zebra la');
  const offered=open.getByRole('listbox',{name:t.mentionSomeone});
  const cardOption=offered.locator(`[data-card="${target}"]`);
  await expect(cardOption).toContainText(`Zebra launch en`);
  await expect(cardOption).toContainText(fill(t.mentionCardOn,`Mentions en`));
  await author.page.screenshot({path:test.info().outputPath(`plan-board-mention-card-en.png`)});
  await cardOption.click();
  await expect(box).toHaveValue(`Read @Zebra launch en `);
  await author.page.keyboard.type('and @Zebra se');
  await offered.locator(`[data-board="${secret}"]`).click();
  await box.press('Control+Enter');
  await expect(box).toHaveCount(0);
  const comment=open.locator('.history-item.comment').first();
  await expect(comment.locator(`[data-mention-card="${target}"] a`)).toHaveText(`@Zebra launch en`);
  await expect(comment.locator(`[data-mention-board="${secret}"] a`)).toHaveText(`@Zebra secrets en`);
  await expect.poll(async ()=>(await laneRowsAsync(`select body from plan_board.comments where card_id='${card}'`))).toEqual([{body:`Read [@card](card:${target}) and [@board](board:${secret})`}]);
  await author.page.screenshot({path:test.info().outputPath(`plan-board-mention-drawn-en.png`)});

  // The description's @ offers them too.
  await open.getByRole('button',{name:t.addDescription}).click();
  const area=open.getByRole('textbox',{name:t.description});
  await author.page.keyboard.type('Before @Zebra se');
  await open.locator('#description-suggestions').getByText(`Zebra secrets en`).click();
  await expect(area).toHaveValue(`Before [@Zebra secrets en](board:${secret}) `);
  await open.getByRole('button',{name:t.save,exact:true}).click();
  await expect(open.locator(`.card-description [data-mention-board="${secret}"] a`)).toHaveText(`@Zebra secrets en`);
  await expect.poll(async ()=>(await laneRowsAsync(`select description from plan_board.cards where id='${card}'`))).toEqual([{description:`Before [@board](board:${secret}) `}]);

  // The Member, not on the private board, reads the card's name and no title of the board.
  await reader.page.goto(`${frame}/c/${card}`);
  const seen=inside(reader.page).getByRole('dialog',{name:'Talking'});
  const theirs=seen.locator('.history-item.comment').first();
  await expect(theirs.locator(`[data-mention-card="${target}"] a`)).toHaveText(`@Zebra launch en`);
  await expect(theirs.locator(`[data-mention-board="${secret}"]`)).toHaveText(`@${t.mentionHiddenBoard}`);
  await expect(theirs.locator(`[data-mention-board="${secret}"] a`)).toHaveCount(0);
  await expect(seen.locator(`.card-description [data-mention-board="${secret}"]`)).toHaveText(`@${t.mentionHiddenBoard}`);
  await expect(seen).not.toContainText(`Zebra secrets en`);
  await reader.page.screenshot({path:test.info().outputPath(`plan-board-mention-hidden-en.png`)});
  // Their @ offers no board they may not read.
  await seen.getByRole('button',{name:t.writeComment}).click();
  await seen.getByRole('textbox',{name:t.writeComment}).click();
  await reader.page.keyboard.type('@Zebra');
  await expect(seen.getByRole('listbox',{name:t.mentionSomeone}).locator(`[data-card="${target}"]`)).toBeVisible();
  await expect(seen.getByRole('listbox',{name:t.mentionSomeone}).locator(`[data-board="${secret}"]`)).toHaveCount(0);
  await reader.page.keyboard.press('Escape');

  // The card's mention opens it.
  await theirs.locator(`[data-mention-card="${target}"] a`).click();
  await expect(reader.page).toHaveURL(new RegExp(`/c/${target}$`));
  await expect(inside(reader.page).getByRole('dialog',{name:`Zebra launch en`})).toBeVisible();
 } finally { await Promise.all([author.context.close(),reader.context.close()]); }
});
