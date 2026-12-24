'use client';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { costEach, moneyDigits, type CostEach, type FigureName, type Period } from '@/lib/numbers.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { Amount, SalesPeriod, SalesRead, SalesRule } from '@/lib/engine/sales.mjs';
import { AgentsOlder } from '@/app/agents-older';
import type { AppRead } from './app-read';
import { SalesRuleDialog } from './sales-rule';
import { metaAds, SpendTile } from './spend';
import { FigureTile, oldest, type Value } from './tile';

// The top of Numbers (#4198, #4199): the spend from the Company's Meta Ads app, its leads, sales and revenue from its Odoo
// app, and what one sale and one lead cost, worked out from the two. Administrators and Managers alone are drawn them, and
// the routes give them to nobody else. An Administrator sets what counts as a sale and as a lead; the tiles say which rule
// is in use. Which of them stand on the page, and where, is the Company's layout (tiles.tsx).
export const odoo='Odoo';
const count=(value:number):Value[]=>[{value,digits:0}];
// An order's total, one amount a currency; nothing sold is 0 in no currency.
export const money=(sums:Amount[]):Value[]=>sums.length?sums.map(({currency,value})=>({currency,value:Number(value),digits:moneyDigits(Number(value),currency)})):count(0);

export function AppFigure({name,company,period,owner,spend,sales}:{name:FigureName,company:string,period:Period,owner:boolean,spend:AppRead<AdSpend>,sales:AppRead<SalesRead>}) {
 const {t}=useI18n(); const [ruling,setRuling]=useState<SalesRule|null>(null);
 if(name==='spend') return <SpendTile company={company} period={period} owner={owner} spend={spend}/>;
 if(name==='costPerSale'||name==='costPerLead') return <CostTile company={company} name={name} label={t(name==='costPerSale'?'numbersCostPerSale':'numbersCostPerLead')} period={period} spend={spend} sales={sales}/>;
 const rule=sales.read?.state==='read'?sales.read.rule:null;
 const change=(label:string)=>owner&&rule&&<button type="button" className="link-btn" onClick={()=>setRuling(rule)}>{label}</button>;
 const own=(line:string,filter:string)=><details className="kpi__rule"><summary>{line}</summary><code dir="ltr">{filter}</code></details>;
 return <>{name==='leads'?<OdooTile company={company} name="leads" label={t('numbersLeads')} period={period} sales={sales} part="leads" values={one=>one.leads.state==='read'?count(one.leads.count):null}
    rule={rule&&(rule.leads?own(t('numbersLeadsOwn'),rule.leads.filter):t('numbersLeadsFirst'))} act={change(t('numbersRuleLead'))}/>
   :name==='sales'?<OdooTile company={company} name="sales" label={t('numbersSales')} period={period} sales={sales} part="sales" values={one=>one.sales.state==='read'?count(one.sales.count):null}
    rule={rule&&(rule.sales?own(t('numbersSalesOwn',rule.sales.date),rule.sales.filter):t('numbersSalesFirst'))} act={change(t('numbersRuleSale'))}/>
   :<OdooTile company={company} name="revenue" label={t('numbersRevenue')} period={period} sales={sales} part="sales" values={one=>one.sales.state==='read'?money(one.sales.revenue):null} rule={rule&&t('numbersRevenueNote')}/>}
  {ruling&&<SalesRuleDialog company={company} rule={ruling} saved={()=>sales.again(false)} closed={()=>setRuling(null)}/>}</>;
}

// A figure Odoo gives: leads, sales or revenue, with the rule it is counted by.
function OdooTile({company,name,label,period,sales:{read,reading,again},part,values,rule,act}:{company:string,name:'leads'|'sales'|'revenue',label:string,period:Period,sales:AppRead<SalesRead>,part:'leads'|'sales',
 values:(one:SalesPeriod)=>Value[]|null,rule:ReactNode,act?:ReactNode}) {
 const {t}=useI18n();
 const whole=read?.state==='read'?read:null, shown=whole&&values(whole.current);
 const unread=read?.state==='unread'||whole!==null&&!shown, halfUnread=whole!==null&&!values(whole.previous);
 const at=(one?:SalesPeriod)=>one?.[part].state==='read'?one[part].at:null;
 return <FigureTile name={name} label={label} period={period} reading={reading} first={read===null} values={shown} alert={unread}
  note={read?.state==='older'?<AgentsOlder company={company} onUpdated={()=>again(false)}/>:read?.state==='no_app'?t('numbersNoSource'):unread?t('numbersUnread'):null} app={odoo} span={whole?.current} before={whole&&values(whole.previous)} beforeSpan={whole?.previous}
  at={oldest(at(whole?.current),at(whole?.previous))}>
  {rule&&<div className="kpi__delta">{rule}</div>}
  {whole||unread?<span className="kpi__acts">
   {(unread||halfUnread)&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(false)}>{t('tryAgain')}</button>}
   {shown&&name!=='revenue'&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(true)}>{t('numbersReadAgain')}</button>}{act}</span>:null}
 </FigureTile>;
}

// What one sale or one lead cost: only from the two Apps' whole readings of the same days (lib/numbers.mjs costEach).
function CostTile({company,name,label,period,spend,sales}:{company:string,name:'costPerSale'|'costPerLead',label:string,period:Period,spend:AppRead<AdSpend>,sales:AppRead<SalesRead>}) {
 const {t}=useI18n(); const sale=name==='costPerSale';
 const each=(when:'current'|'previous')=>{
  const span=sales.read?.state==='read'?sales.read[when]:null;
  return costEach(spend.read?.state==='read'?spend.read[when]:null,span&&{since:span.since,until:span.until,...(sale?span.sales:span.leads)});
 };
 const values=(one:CostEach)=>'why' in one?null:[{currency:one.currency,value:one.value,digits:moneyDigits(one.value,one.currency)}];
 const now=each('current'),then=each('previous'); const span=sales.read?.state==='read'?sales.read:null;
 const why={unread:sale?'numbersCostSaleUnread':'numbersCostLeadUnread',none:sale?'numbersCostNoSales':'numbersCostNoLeads',currencies:sale?'numbersCostSaleCurrencies':'numbersCostLeadCurrencies'} as const;
 const first=spend.read===null||sales.read===null, shown=!first&&!('why' in now);
 const older=[spend,sales].filter(one=>one.read?.state==='older');
 return <FigureTile name={name} label={label} period={period} reading={spend.reading||sales.reading} first={first} values={first?null:values(now)} note={older.length?<AgentsOlder company={company} onUpdated={()=>older.forEach(one=>one.again(false))}/>:!first&&'why' in now?t(why[now.why]):null}
  app={t('numbersApps',metaAds,odoo)} span={shown?span?.current:null} beforeSpan={shown?span?.previous:null} before={!('why' in then)?values(then):then.why==='none'?[]:then.why==='unread'?null:then.why}
  at={shown?oldest(now.at,'why' in then?null:then.at):null}/>;
}
