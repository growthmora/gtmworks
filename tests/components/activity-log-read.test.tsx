import { expect, test } from 'vitest';
import { entryLine } from '@/lib/activity-log-line';
import { readKnowledgeEdits, readLogPage } from '@/lib/activity-log-read';
import { i18n } from '@/lib/i18n.mjs';

// The Activity log's "Who" names the doer (#3284): for an Agent as for a person, the rows it wrote, never the rows a
// person wrote about it (switching its Skill, pausing its Routine), which its details panel lists on its own.
// The fake reads `company_log` from memory, applying each `eq` filter, so a filter the read asks is the rows it gets.
type Row={id:number,company_id:string,actor_kind:string,actor_id:string|null,agent_id:string|null,action:string,created_at:string};
function fakeDb(rows:Row[]) {
 const table=()=>{
  const filters:((row:Row)=>boolean)[]=[]; let head=false;
  const query:Record<string,unknown>={
   select:(_columns:string,options?:{head?:boolean})=>{ head=!!options?.head; return query; },
   eq:(column:keyof Row,value:unknown)=>{ filters.push(row=>row[column]===value); return query; },
   gte:(column:keyof Row,value:unknown)=>{ filters.push(row=>String(row[column])>=String(value)); return query; },
   lt:(column:keyof Row,value:unknown)=>{ filters.push(row=>String(row[column])<String(value)); return query; },
   lte:(column:keyof Row,value:unknown)=>{ filters.push(row=>String(row[column])<=String(value)); return query; },
   in:(column:keyof Row,values:unknown[])=>{ filters.push(row=>values.includes(row[column])); return query; },
   // The page's own cursor: earlier than the moment, or the same moment and a smaller id.
   or:(expression:string)=>{ const match=/^created_at\.lt\."([^"]+)",id\.lt\.(\d+)$/.exec(expression);
    if(!match) throw new Error('the log read no filter of rows about someone');
    filters.push(row=>row.created_at<match[1]||(row.created_at===match[1]&&row.id<Number(match[2]))); return query; },
   order:()=>query, limit:()=>query,
   then:(resolve:(value:unknown)=>unknown)=>{ const found=rows.filter(row=>filters.every(filter=>filter(row))); return resolve({data:head?null:found,count:found.length,error:null}); },
  };
  return query;
 };
 return {from:table} as unknown as Parameters<typeof readLogPage>[0];
}

const lead='a0000000-0000-0000-0000-000000000001', karim='b0000000-0000-0000-0000-000000000001';
const at=(n:number)=>`2026-12-1${n}T10:00:00Z`;
const log:Row[]=[
 {id:1,company_id:'c',actor_kind:'agent',actor_id:lead,agent_id:lead,action:'agent_changed',created_at:at(1)},
 {id:2,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:lead,action:'agent_changed',created_at:at(2)},
 {id:3,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:lead,action:'agent_changed',created_at:at(3)},
];

test('Who set to an Agent lists only the rows that Agent wrote, as Who set to a person lists only theirs',async()=>{
 const agent=await readLogPage(fakeDb(log),'c',{kind:'agent',id:lead},null);
 expect(agent.entries.map(row=>row.id)).toEqual([1]);
 expect(agent.count).toBe(1);
 const person=await readLogPage(fakeDb(log),'c',{kind:'person',id:karim},null);
 expect(person.entries.map(row=>row.id)).toEqual([2,3]);
 expect(person.count).toBe(2);
});

// #3370: the kind and the period narrow the rows the server reads and the count it shows, page and count alike.
test('the kind and period filters read only their rows, and the count agrees',async()=>{
 // The fake returns its rows in this order, as the database's newest-first read does.
 const rows:Row[]=[
  {id:2,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:null,action:'member_changed',created_at:'2026-12-14T10:00:00Z'},
  {id:1,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:null,action:'app_connected',created_at:'2026-12-14T09:00:00Z'},
  {id:4,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:null,action:'card_changed',created_at:'2026-12-14T11:00:00Z'},
  {id:3,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:null,action:'app_connected',created_at:'2026-12-01T09:00:00Z'},
 ];
 const page=await readLogPage(fakeDb(rows),'c',{kind:'all'},null,{from:'2026-12-08T00:00:00.000Z',to:'2026-12-15T00:00:00.000Z',actions:['app_connected','member_changed']});
 expect(page.entries.map(row=>row.id)).toEqual([2,1]);
 expect(page.count).toBe(2);
 const older=await readLogPage(fakeDb(rows),'c',{kind:'all'},{at:'2026-12-14T10:00:00Z',id:'2'},{from:'2026-12-08T00:00:00.000Z',to:'2026-12-15T00:00:00.000Z',actions:['app_connected','member_changed']});
 expect(older.entries.map(row=>row.id)).toEqual([1]);
});

// #3370: an automatic line carries its own plain words, a line whose thing is gone has no link, and one whose thing lives does.
test('an automatic line carries its plain words only where there is something to do, and a living thing its link',()=>{
 const people={members:[{person_id:karim,removed_at:null,people:{name:'Karim'}},{person_id:'gone',removed_at:'removed',people:{name:'Gone'}}],
  agents:[{id:lead,name:'Lead',connection_id:'c',is_default:true}]};
 const rename=entryLine({id:1,created_at:'2026-12-14T09:00:00Z',actor_kind:'system',actor_id:null,subject:'agent',agent_id:lead,
  action:'reserved_skill_renamed',details:{agent_name:'Lead',skill:'task-drafts',renamed_to:'task-drafts-own'}},people,i18n().t);
 expect(rename.auto).toBeUndefined();
 const fallback=entryLine({id:4,created_at:'2026-12-14T09:00:00Z',actor_kind:'system',actor_id:null,subject:'agent',agent_id:lead,
  action:'fallback_model_used',details:{agent_name:'Lead',from_model:'a',to_model:'b'}},people,i18n().t);
 expect(fallback.auto).toBe('logAutoFallbackUsed');
 const setting=entryLine({id:2,created_at:'2026-12-14T09:00:00Z',actor_kind:'person',actor_id:karim,subject:'agent',agent_id:lead,
  action:'agent_setting_changed',details:{agent_name:'Lead',field:'about'}},people,i18n().t);
 expect([setting.auto,setting.link]).toEqual([undefined,{kind:'agent',id:lead,inAct:'Lead'}]);
 const removedAgent=entryLine({id:3,created_at:'2026-12-14T09:00:00Z',actor_kind:'person',actor_id:karim,subject:'agent',agent_id:'gone',
  action:'agent_setting_changed',details:{agent_name:'Gone',field:'about'}},people,i18n().t);
 expect(removedAgent.link).toBeUndefined();
 const removedMember=entryLine({id:4,created_at:'2026-12-14T09:00:00Z',actor_kind:'person',actor_id:karim,subject:'member',person_id:'gone',
  action:'member_changed',details:{person_name:'Gone'}},people,i18n().t);
 expect(removedMember.link).toBeUndefined();
});

// #3384: a Routine's line links only to the Engine's own id, read for its Agent: a Routine gone from the Engine keeps the
// row's words and no link, a live one still links, and a read that could not be made keeps the link it had.
test('a Routine line links only while the Engine holds its id',()=>{
 const people={members:[],agents:[{id:lead,name:'Lead',connection_id:'c',is_default:true}]};
 const row={id:5,created_at:'2026-12-14T09:00:00Z',actor_kind:'person' as const,actor_id:karim,subject:'agent' as const,agent_id:lead,
  action:'routine_changed',details:{agent_name:'Lead',routine:'Weekly report',routine_id:'aa00000000b1'}};
 const line=(routines?:ReadonlyMap<string,ReadonlySet<string>>)=>entryLine(row,people,i18n().t,routines);
 expect(line(new Map([[lead,new Set(['aa00000000b1'])]])).link).toEqual({kind:'routine',agent:lead,id:'aa00000000b1'});
 const gone=line(new Map([[lead,new Set(['bb00000000b2'])]]));
 expect([gone.link,gone.obj]).toEqual([undefined,'Weekly report']);
 // An Agent the Engine did not answer for, or no read at all: the line keeps the link it had.
 expect(line(new Map([['a9',new Set(['cc00000000c3'])]])).link).toEqual({kind:'routine',agent:lead,id:'aa00000000b1'});
 expect(line().link).toEqual({kind:'routine',agent:lead,id:'aa00000000b1'});
 // An Agent removed for good keeps its rows but no Routine to open, whether or not the Engine's read answered.
 const removed={members:[],agents:[]};
 expect(entryLine(row,removed,i18n().t).link).toBeUndefined();
 expect(entryLine(row,removed,i18n().t,new Map()).link).toBeUndefined();
});

// #5283: a Task's line links only to a Task the reader sees on its board: one deleted since, or given to an Agent hidden
// from them, keeps the row's words and no link, and a board that did not answer keeps the link it had.
test('a Task line links only while the reader sees the Task on its board',()=>{
 const people={members:[],agents:[]};
 const row={id:6,created_at:'2026-12-14T09:00:00Z',actor_kind:'person' as const,actor_id:karim,subject:'company' as const,agent_id:null,
  action:'task_archived',details:{task:'t_1',board:'launch',title:'December ads'}};
 const line=(tasks?:ReadonlyMap<string,ReadonlySet<string>>)=>entryLine(row,people,i18n().t,undefined,tasks);
 const link={kind:'task',id:'t_1',board:'launch'};
 expect(line(new Map([['launch',new Set(['t_1'])]])).link).toEqual(link);
 const unseen=line(new Map([['launch',new Set(['t_2'])]]));
 expect([unseen.link,unseen.obj]).toEqual([undefined,'December ads']);
 expect(line(new Map([['default',new Set(['t_2'])]])).link).toEqual(link);
 expect(line().link).toEqual(link);
});

// #3996: the knowledge edits of the log rows shown are read by their company_audit id, with the reader's own session;
// an empty or failed read is told apart, so a failed read never marks a kept edit as having lost its text.
test('the knowledge edit texts are read for the shown edits alone, and a failed read is null', () => {
 const rows = [
  { id: 1, created_at: '2026-12-14T09:00:00Z', actor_kind: 'person', actor_id: null, subject: 'company', action: 'company_knowledge_changed', source: 'company_audit', source_id: 10 },
  { id: 2, created_at: '2026-12-14T08:00:00Z', actor_kind: 'person', actor_id: null, subject: 'company', action: 'company_knowledge_changed', source: 'company_audit', source_id: 9 },
  { id: 3, created_at: '2026-12-14T07:00:00Z', actor_kind: 'person', actor_id: null, subject: 'company', action: 'company_changed', source: 'company_audit', source_id: 8 },
 ];
 const seen: { columns?: string, ids?: unknown[] } = {};
 const db = { from: (table: string) => {
  expect(table).toBe('company_knowledge_edits');
  const query = {
   select: (columns: string) => { seen.columns = columns; return query; },
   eq: () => query,
   in: async (_column: string, ids: unknown[]) => { seen.ids = ids; return { data: [{ audit_id: 10, old_text: 'Old', new_text: 'New' }], error: null }; },
  };
  return query;
 } };
 return readKnowledgeEdits(db as never, 'c', rows as never).then(edits => {
  expect(seen.ids).toEqual([10, 9]);
  expect(seen.columns).toBe('audit_id,old_text,new_text');
  expect([...edits!.entries()]).toEqual([[10, { old: 'Old', new: 'New' }]]);
  const failing = { from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: null, error: { message: 'nope' } }) }) }) }) };
  return readKnowledgeEdits(failing as never, 'c', rows as never);
 }).then(none => {
  expect(none).toBeNull();
 });
});
