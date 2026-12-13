import type { UsageRow } from '@/lib/company-app-items';
import type { i18n } from '@/lib/i18n.mjs';

// Tokens per Agent of each company this person manages (#347, #32), each Agent's Hermes profile's own count
// (managedUsage): a profile two Agents still share is one row with both names. Token counts only; prices depend on each
// install's model plan. The settings overlay's Usage section draws them in the browser (#898); the old usage page's
// address opens that section (#900).
type T=ReturnType<typeof i18n>['t'];
//
// A Company column only when the rows are of more than one Company (#3284): opened inside one, it would say the same name
// on every row and push the figures off a phone. On a narrow panel (app/settings.css) the Company is drawn under the
// Agent's name instead of in a column of its own, so every figure is beside its name with no sideways scroll.
export function UsageTable({t,locale,rows}:{t:T,locale:string,rows:UsageRow[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const names=new Intl.ListFormat(locale,{type:'unit'});
 const manyCompanies=new Set(rows.map(row=>row.company_id)).size>1;
 return <div className="panel table-wrap section-title"><table className="table usage-table"><thead><tr>{manyCompanies&&<th scope="col" className="usage-co">{t('usageCompany')}</th>}<th scope="col">{t('usageAgent')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageSessions')}</th></tr></thead>
  <tbody>{rows.map(row=><tr key={`${row.company_id}:${row.agents[0]?.id}`}>{manyCompanies&&<td dir="auto" className="usage-co">{row.company_name}</td>}<td dir="auto" className="usage-agent" data-company={manyCompanies?row.company_name:undefined}>{names.format(row.agents.map(agent=>agent.name))}</td>
   {row.input===null||row.output===null||row.sessions===null?<td colSpan={3}>{t('usageUnknown')}</td>:<><td>{count(row.input)}</td><td>{count(row.output)}</td><td>{count(row.sessions)}</td></>}</tr>)}</tbody></table></div>;
}

// The models one company's Agents ran on in the period (#32), each model's own count from Hermes's by_model rows added
// across that company's profiles. It stands apart from the totals above: Hermes merges auxiliary usage into it, so its
// sum can pass them. No price is shown.
export function UsageModels({t,locale,models}:{t:T,locale:string,models:{model:string,input:number,output:number,sessions:number}[]}) {
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 return <div className="panel table-wrap section-title"><table className="table usage-table usage-models"><thead><tr><th scope="col">{t('usageModel')}</th><th scope="col">{t('usageInput')}</th><th scope="col">{t('usageOutput')}</th><th scope="col">{t('usageSessions')}</th></tr></thead>
  <tbody>{models.map(model=><tr key={model.model}><th scope="row" dir="auto">{model.model}</th><td>{count(model.input)}</td><td>{count(model.output)}</td><td>{count(model.sessions)}</td></tr>)}</tbody></table></div>;
}
