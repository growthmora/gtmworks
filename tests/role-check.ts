import { laneRowsAsync } from './fresh-seed';

// The role check's oracle (#3701; design-reference-layout/NOTES.md, Round 10 §C9 and §E): the whole public schema read
// row by row before and after a person works the shell, and every row that came, went or changed judged by whose it is.
// - A row with an owner column is personal: only its owner may change it, whatever their role.
// - A row with none is shared: a Viewer changes no shared row.
// What the app writes for any signed-in person by design is left out by column, each with its reason, so the rest of its
// row is still judged; nothing a press can write is left out.
export type Snapshot=Map<string,Set<string>>;
const owners=['person_id','user_id','owner_id','author_id','created_by','requested_by','actor_id','member_id'];
// A table whose own key is its owner: a person's row is theirs.
const keyedByOwner:Record<string,string>={people:'id'};

const byDesign:Record<string,string[]>={
 // Any active member's use marks the install used, once a minute and with no who or what, so an automatic update waits
 // for a quiet hour (#2889, ADR 0058): a Viewer's page opened writes it as anyone's does.
 install_updates:['used_at'],
};

// The Plan board's own schema (#3702) is judged the same way, by its one owner column: a row of `person_id` is that
// person's (their star, their watch, their view, a request of theirs). Its authorship columns (`created_by`, `made_by`)
// name who wrote a shared row, not whose it is. A notification is the act of its `actor_id`, who may tell another person
// (a Viewer's own Ask to join tells the board's Admins). A board's and a card's members are put there by those who may
// add them: each is a shared row, which a Viewer still writes none of.
const ownersOf:Record<string,string[]>={public:owners,plan_board:['person_id']};
const ownedBy:Record<string,Record<string,string>>={plan_board:{notifications:'actor_id'}};
const aboutSomeone:Record<string,string[]>={plan_board:['members','card_members']};

export async function snapshot(schema:'public'|'plan_board'='public'):Promise<Snapshot> {
 const tables=(await laneRowsAsync<{name:string}>(`select table_name as name from information_schema.tables
  where table_schema='${schema}' and table_type='BASE TABLE' order by 1`)).map(row=>row.name);
 const row=(name:string)=>(schema==='public'?byDesign[name]??[]:[]).reduce((json,column)=>`${json} - '${column}'`,'to_jsonb(x)');
 const rows=await laneRowsAsync<{t:string,j:string}>(tables.map(name=>`select '${name}' as t, (${row(name)})::text as j from ${schema}."${name}" x`).join('\nunion all\n'));
 const kept:Snapshot=new Map(tables.map(name=>[name,new Set<string>()]));
 for(const row of rows) kept.get(row.t)!.add(row.j);
 return kept;
}

// Every row the person was not free to change, named: "<table>: <whose> row <how>".
export function leaks(before:Snapshot,after:Snapshot,{person,viewer,schema='public'}:{person:string,viewer:boolean,schema?:'public'|'plan_board'}) {
 const found:string[]=[];
 for(const [table,rows] of after){
  const was=before.get(table)??new Set<string>();
  const changed=[...[...rows].filter(row=>!was.has(row)).map(row=>['written',row]),...[...was].filter(row=>!rows.has(row)).map(row=>['removed',row])];
  for(const [how,row] of changed){
   const value=JSON.parse(row) as Record<string,unknown>;
   const owner=(aboutSomeone[schema]??[]).includes(table)?undefined:ownedBy[schema]?.[table]??(schema==='public'?keyedByOwner[table]:undefined)??ownersOf[schema]!.find(column=>Object.hasOwn(value,column)&&value[column]!==null);
   if(owner&&value[owner]!==person) found.push(`${table}: another person's row ${how} (${owner} ${String(value[owner])}): ${row.slice(0,160)}`);
   else if(!owner&&viewer) found.push(`${table}: a shared row ${how} by a Viewer: ${row.slice(0,160)}`);
  }
 }
 return found;
}
