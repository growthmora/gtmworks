import { expect, test } from 'vitest';
import { readLogPage } from '@/lib/activity-log-read';

// The Activity log's "Who" names the doer (#3284): for an Agent as for a person, the rows it wrote, never the rows a
// person wrote about it (switching its Skill, pausing its Routine), which its details panel lists on its own.
// The fake reads `company_log` from memory, applying each `eq` filter, so a filter the read asks is the rows it gets.
type Row={id:number,company_id:string,actor_kind:string,actor_id:string|null,agent_id:string|null,created_at:string};
function fakeDb(rows:Row[]) {
 const table=()=>{
  const filters:((row:Row)=>boolean)[]=[]; let head=false;
  const query:Record<string,unknown>={
   select:(_columns:string,options?:{head?:boolean})=>{ head=!!options?.head; return query; },
   eq:(column:keyof Row,value:unknown)=>{ filters.push(row=>row[column]===value); return query; },
   or:()=>{ throw new Error('the log read no filter of rows about someone'); },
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
 {id:1,company_id:'c',actor_kind:'agent',actor_id:lead,agent_id:lead,created_at:at(1)},
 {id:2,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:lead,created_at:at(2)},
 {id:3,company_id:'c',actor_kind:'person',actor_id:karim,agent_id:lead,created_at:at(3)},
];

test('Who set to an Agent lists only the rows that Agent wrote, as Who set to a person lists only theirs',async()=>{
 const agent=await readLogPage(fakeDb(log),'c',{kind:'agent',id:lead},null);
 expect(agent.entries.map(row=>row.id)).toEqual([1]);
 expect(agent.count).toBe(1);
 const person=await readLogPage(fakeDb(log),'c',{kind:'person',id:karim},null);
 expect(person.entries.map(row=>row.id)).toEqual([2,3]);
 expect(person.count).toBe(2);
});
