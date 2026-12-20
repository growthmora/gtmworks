import Link from '@/lib/link';
import { usageMoney } from '@/lib/settings-sections.mjs';
import type { UsageRow } from '@/lib/company-app-items';
import type { i18n } from '@/lib/i18n.mjs';

// Tokens and cost per Agent of each company this person manages (#347, #32, #3369), each Agent's Hermes profile's own
// count (managedUsage): a profile two Agents still share is one row with both names. The Engine's estimate is its own,
// in dollars, and it counts auxiliary use in the model table, so that table is never added to the totals. The settings
// overlay's Usage section draws them in the browser (#898); the old usage page's address opens that section (#900).
type T=ReturnType<typeof i18n>['t'];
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
 return <div className="panel table-wrap section-title"><table className="table usage-table"><thead><tr>{manyCompanies&&<th scope="col" className="usage-co">{t('usageCompany')}</th>}<th scope="col">{t('usageAgent')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageSessions')}</th></tr></thead>
  <tbody>{rows.map(row=><tr key={`${row.company_id}:${row.agents[0]?.id}`}>{manyCompanies&&<td dir="auto" className="usage-co">{row.company_name}</td>}<td dir="auto" className="usage-agent" data-company={manyCompanies?row.company_name:undefined}>{agentsOf(row)}</td>
   {row.input===null||row.output===null||row.sessions===null?<td colSpan={3}>{t('usageUnknown')}</td>:<><td>{count(row.input)}</td><td>{count(row.output)}</td><td>{count(row.sessions)}</td></>}</tr>)}</tbody></table></div>;
}

// The Engine's cost per day (#3369): each calendar day's sessions and estimated cost, newest first, from the daily rows
// Hermes answers beside its totals. A day's cost the Engine did not answer reads as unavailable, never as zero.
export function UsageDays({t,locale,days}:{t:T,locale:string,days:{day:string,sessions:number,cost:number|null}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const dayName=new Intl.DateTimeFormat(locale,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-days"><thead><tr><th scope="col">{t('usageDay')}</th><th scope="col">{t('usageSessions')}</th><th scope="col">{t('usageCost')}</th></tr></thead>
  <tbody>{days.map(day=><tr key={day.day}><th scope="row" dir="auto"><time dateTime={day.day}>{dayName.format(new Date(`${day.day}T12:00:00Z`))}</time></th><td>{count(day.sessions)}</td><td>{day.cost===null?t('unavailable'):usageMoney(day.cost,locale)}</td></tr>)}</tbody></table></div>;
}

// The models one company's Agents ran on in the period (#32, #3369), each model's own count and the Engine's estimated
// cost from Hermes's by_model rows added across that company's profiles. Its sessions stay in the per-agent table, so a
// phone keeps this one to four columns; it stands apart from the totals above because Hermes merges auxiliary usage into
// it, so its sum can pass them, and the section says why under this table.
export function UsageModels({t,locale,models}:{t:T,locale:string,models:{model:string,input:number,output:number,sessions:number,cost:number|null}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-models"><thead><tr><th scope="col">{t('usageModel')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageCost')}</th></tr></thead>
  <tbody>{models.map(model=><tr key={model.model}><th scope="row" dir="auto">{model.model}</th><td>{count(model.input)}</td><td>{count(model.output)}</td><td>{model.cost===null?t('unavailable'):usageMoney(model.cost,locale)}</td></tr>)}</tbody></table></div>;
}
