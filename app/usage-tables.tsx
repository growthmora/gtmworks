import Link from '@/lib/link';
import { usageMoney } from '@/lib/settings-sections.mjs';
import { AgentsOlder } from './agents-older';
import { useSettingsRedraw } from './settings-redraw';
import type { UsageRow } from '@/lib/company-app-items';
import type { i18n } from '@/lib/i18n.mjs';

// Tokens and cost per Agent of each company this person manages (#347, #32, #3369), each Agent's Hermes profile's own
// count (managedUsage): a profile two Agents still share is one row with both names. The Engine's estimate is its own,
// in dollars, and it counts auxiliary use in the model table, so that table is never added to the totals. The settings
// overlay's Usage section draws them in the browser (#898); the old usage page's address opens that section (#900).
type T=ReturnType<typeof i18n>['t'];
// What the Engine gave no figure for: on every row, said once by the first row's cell for all of them; on some, by each of
// those (#4463). `blank`: how many rows that one cell stands for, 0 when a row has its figure.
const allBlank=<Row,>(rows:Row[],none:(row:Row)=>boolean)=>rows.every(none)?rows.length:0;
function NoFigure({at,blank,words,span}:{at:number,blank:number,words:string,span?:number}) {
 return blank&&at>0?null:<td rowSpan={blank||undefined} colSpan={span}>{words}</td>;
}
//
// A Company column only when the rows are of more than one Company (#3284): opened inside one, it would say the same name
// on every row and push the figures off a phone. On a narrow panel (app/settings.css) the Company is drawn under the
// Agent's name instead of in a column of its own, so every figure is beside its name with no sideways scroll.
// Each Agent's name opens that Agent's chat in its own Company (#3369), found by the row's Company slug because one
// read may hold the rows of every Company the reader manages: a profile two Agents share gives each its own way there.
export function UsageTable({t,locale,rows}:{t:T,locale:string,rows:UsageRow[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const names=new Intl.ListFormat(locale,{type:'unit'});
 const manyCompanies=new Set(rows.map(row=>row.company_id)).size>1;
 const agentsOf=(row:UsageRow)=>{
  let next=0;
  return names.formatToParts(row.agents.map(agent=>agent.name)).map(part=>{
   if(part.type!=='element') return part.value;
   const agent=row.agents[next++];
   return <Link key={agent.id} href={`/c/${row.company_slug}/chat/${agent.id}`}>{part.value}</Link>;
  });
 };
 const blank=allBlank(rows,row=>row.input===null||row.output===null||row.sessions===null);
 return <div className="panel table-wrap section-title"><table className="table usage-table"><thead><tr>{manyCompanies&&<th scope="col" className="usage-co">{t('usageCompany')}</th>}<th scope="col">{t('usageAgent')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageSessions')}</th></tr></thead>
  <tbody>{rows.map((row,at)=><tr key={`${row.company_id}:${row.agents[0]?.id}`}>{manyCompanies&&<td dir="auto" className="usage-co">{row.company_name}</td>}<td dir="auto" className="usage-agent" data-company={manyCompanies?row.company_name:undefined}>{agentsOf(row)}</td>
   {row.input===null||row.output===null||row.sessions===null?<NoFigure at={at} blank={blank} words={t('usageUnknown')} span={3}/>:<><td>{count(row.input)}</td><td>{count(row.output)}</td><td>{count(row.sessions)}</td></>}</tr>)}</tbody></table></div>;
}

// The Engine's use per day (#3369, #3996): each calendar day's tokens, runs and chats, API calls and estimated cost,
// newest first, from the daily rows Hermes answers beside its totals. A day's cost the Engine did not answer reads as
// unavailable, never as zero.
export function UsageDays({t,locale,days}:{t:T,locale:string,days:{day:string,sessions:number,cost:number|null,input:number,output:number,apiCalls:number}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const dayName=new Intl.DateTimeFormat(locale,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
 const blank=allBlank(days,day=>day.cost===null);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-days"><thead><tr><th scope="col">{t('usageDay')}</th><th scope="col">{t('usageTokens')}</th><th scope="col">{t('usageSessions')}</th><th scope="col">{t('usageApiCalls')}</th><th scope="col">{t('usageCost')}</th></tr></thead>
  <tbody>{days.map((day,at)=><tr key={day.day}><th scope="row" dir="auto"><time dateTime={day.day}>{dayName.format(new Date(`${day.day}T12:00:00Z`))}</time></th><td>{count(day.input+day.output)}</td><td>{count(day.sessions)}</td><td>{count(day.apiCalls)}</td>{day.cost===null?<NoFigure at={at} blank={blank} words={t('unavailable')}/>:<td>{usageMoney(day.cost,locale)}</td>}</tr>)}</tbody></table></div>;
}

// The models one company's Agents ran on in the period (#32, #3369), each model's own count and the Engine's estimated
// cost from Hermes's by_model rows added across that company's profiles. Its sessions stay in the per-agent table, so a
// phone keeps this one to four columns; it stands apart from the totals above because Hermes merges auxiliary usage into
// it, so its sum can pass them, and the section says why under this table.
export function UsageModels({t,locale,models}:{t:T,locale:string,models:{model:string,input:number,output:number,sessions:number,cost:number|null}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const blank=allBlank(models,model=>model.cost===null);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-models"><thead><tr><th scope="col">{t('usageModel')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageCost')}</th></tr></thead>
  <tbody>{models.map((model,at)=><tr key={model.model}><th scope="row" dir="auto">{model.model}</th><td>{count(model.input)}</td><td>{count(model.output)}</td>{model.cost===null?<NoFigure at={at} blank={blank} words={t('unavailable')}/>:<td>{usageMoney(model.cost,locale)}</td>}</tr>)}</tbody></table></div>;
}


// Tokens by kind of work (#3996): each Agent's profile splits its tokens into private Conversations, the team chat,
// Tasks and Routines from the Engine's own session source, and anything else the Engine does not name as one of them
// stays Other. A profile the Engine could not separate says so, never guessing a kind.
const kindLabels={conversations:'usageKindConversations',teamChat:'usageKindTeamChat',tasks:'usageKindTasks',routines:'usageKindRoutines',other:'usageKindOther'} as const;
export function UsageKinds({t,locale,rows,company}:{t:T,locale:string,rows:UsageRow[],company:string}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const names=new Intl.ListFormat(locale,{type:'unit'});
 const redraw=useSettingsRedraw();
 const mine=rows.filter(row=>row.company_id===company);
 if(!mine.length) return null;
 // None of them is split: said once for all, not under each name.
 if(mine.every(row=>!row.byKind)) return <p className="use-kinds__none">{mine.some(row=>row.older)?<AgentsOlder company={company} onUpdated={()=>redraw.inPlace()}/>:t('usageKindsUnsupported')}</p>;
 return <div className="use-kinds">{mine.map(row=>{
  const name=names.format(row.agents.map(agent=>agent.name));
  return <div className="use-kinds__row" key={`${row.company_id}:${row.agents[0]?.id??name}`}><bdi className="use-kinds__agent">{name}</bdi>
   {row.older&&!row.byKind?<span className="use-kinds__none"><AgentsOlder company={company} onUpdated={()=>redraw.inPlace()}/></span>:row.byKind?<ul className="use-kinds__list">{(Object.keys(kindLabels) as (keyof typeof kindLabels)[]).filter(kind=>kind!=='other'||row.byKind![kind]>0).map(kind=>
    <li key={kind} data-kind={kind}><span className="use-kinds__k">{t(kindLabels[kind])}</span><span className="num">{count(row.byKind![kind])}</span></li>)}</ul>
    :<span className="use-kinds__none">{t('usageKindUnsupported')}</span>}
  </div>;
 })}</div>;
}

// The top Skills the Engine counted in the period (#3996), with their loads and edits.
export function UsageSkills({t,locale,skills}:{t:T,locale:string,skills:{skill:string,views:number,edits:number,total:number,lastUsed:string|null}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const dayName=new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',timeZone:'UTC'});
 if(!skills.length) return <div className="panel-card"><p className="panel-empty">{t('usageSkillNone')}</p></div>;
 const blank=allBlank(skills,skill=>!skill.lastUsed);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-skills"><thead><tr><th scope="col">{t('usageSkill')}</th><th scope="col">{t('usageSkillLoads')}</th><th scope="col">{t('usageSkillEdits')}</th><th scope="col">{t('usageLastUsed')}</th></tr></thead>
  <tbody>{skills.map((skill,at)=><tr key={skill.skill}><th scope="row" dir="auto">{skill.skill}</th><td>{count(skill.views)}</td><td>{count(skill.edits)}</td>{skill.lastUsed?<td><time dateTime={skill.lastUsed}>{dayName.format(new Date(skill.lastUsed))}</time></td>:<NoFigure at={at} blank={blank} words={t('unavailable')}/>}</tr>)}</tbody></table></div>;
}

// The tools the Engine counted in the period (#3996), with their calls and share of all calls.
export function UsageTools({t,locale,tools}:{t:T,locale:string,tools:{tool:string,count:number,percentage:number|null}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 if(!tools.length) return <div className="panel-card"><p className="panel-empty">{t('usageToolNone')}</p></div>;
 const blank=allBlank(tools,tool=>tool.percentage===null);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-tools"><thead><tr><th scope="col">{t('usageTool')}</th><th scope="col">{t('usageToolCalls')}</th><th scope="col">{t('usageToolShare')}</th></tr></thead>
  <tbody>{tools.map((tool,at)=><tr key={tool.tool}><th scope="row" dir="auto">{tool.tool}</th><td>{count(tool.count)}</td>{tool.percentage===null?<NoFigure at={at} blank={blank} words={t('unavailable')}/>:<td>{`${new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(tool.percentage)}%`}</td>}</tr>)}</tbody></table></div>;
}
