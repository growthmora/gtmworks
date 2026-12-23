'use client';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { costEach, moneyDigits, type CostEach, type Period } from '@/lib/numbers.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { Amount, SalesPeriod, SalesRead, SalesRule } from '@/lib/engine/sales.mjs';
import { useAppRead, type AppRead } from './app-read';
import { Charts } from './charts';
import { FigureRow } from './numbers-client';
import { SalesRuleDialog } from './sales-rule';
import { metaAds, SpendTile } from './spend';
import { FigureTile, oldest, type Value } from './tile';

// The top of Numbers (#4198, #4199): the spend from the Company's Meta Ads app, its leads, sales and revenue from its Odoo
// app, and what one sale and one lead cost, worked out from the two. Administrators and Managers alone are drawn them, and
// the routes give them to nobody else. An Administrator sets what counts as a sale and as a lead; the tiles say which rule
// is in use. Under them, the spend, the leads and the sales by day and by channel (charts.tsx, #4201).
const odoo='Odoo';
const count=(value:number):Value[]=>[{value,digits:0}];
// An order's total, one amount a currency; nothing sold is 0 in no currency.
const money=(sums:Amount[]):Value[]=>sums.length?sums.map(({currency,value})=>({currency,value:Number(value),digits:moneyDigits(Number(value))})):count(0);

export function AppFigures({company,period,owner,noApp}:{company:string,period:Period,owner:boolean,noApp?:ReactNode}) {
 const {t}=useI18n(); const [ruling,setRuling]=useState<SalesRule|null>(null);
 const spend=useAppRead<AdSpend>('/api/numbers/spend',company,period), sales=useAppRead<SalesRead>('/api/numbers/sales',company,period);
 const rule=sales.read?.state==='read'?sales.read.rule:null;
 const change=(label:string)=>owner&&rule&&<button type="button" className="link-btn" onClick={()=>setRuling(rule)}>{label}</button>;
 const own=(line:string,filter:string)=><details className="kpi__rule"><summary>{line}</summary><code dir="ltr">{filter}</code></details>;
 return <><span className="sr-only" role="status">{spend.read===null||sales.read===null?t('numbersReading'):''}</span><FigureRow period={period}>
   <SpendTile company={company} period={period} owner={owner} spend={spend}/>
   <OdooTile name="leads" label={t('numbersLeads')} period={period} sales={sales} part="leads" values={one=>one.leads.state==='read'?count(one.leads.count):null}
    rule={rule&&(rule.leads?own(t('numbersLeadsOwn'),rule.leads.filter):t('numbersLeadsFirst'))} act={change(t('numbersRuleLead'))}/>
   <OdooTile name="sales" label={t('numbersSales')} period={period} sales={sales} part="sales" values={one=>one.sales.state==='read'?count(one.sales.count):null}
    rule={rule&&(rule.sales?own(t('numbersSalesOwn',rule.sales.date),rule.sales.filter):t('numbersSalesFirst'))} act={change(t('numbersRuleSale'))}/>
   <CostTile name="costPerSale" label={t('numbersCostPerSale')} period={period} spend={spend} sales={sales}/>
   <OdooTile name="revenue" label={t('numbersRevenue')} period={period} sales={sales} part="sales" values={one=>one.sales.state==='read'?money(one.sales.revenue):null} rule={rule&&t('numbersRevenueNote')} wide/>
   <CostTile name="costPerLead" label={t('numbersCostPerLead')} period={period} spend={spend} sales={sales}/>
  </FigureRow>
  <Charts company={company} period={period} owner={owner} spend={spend} sales={sales} noApp={noApp}/>
  {ruling&&<SalesRuleDialog company={company} rule={ruling} saved={()=>sales.again(false)} closed={()=>setRuling(null)}/>}</>;
}

// A figure Odoo gives: leads, sales or revenue, with the rule it is counted by.
function OdooTile({name,label,period,sales:{read,reading,again},part,values,rule,act,wide=false}:{name:'leads'|'sales'|'revenue',label:string,period:Period,sales:AppRead<SalesRead>,part:'leads'|'sales',
 values:(one:SalesPeriod)=>Value[]|null,rule:ReactNode,act?:ReactNode,wide?:boolean}) {
 const {t}=useI18n();
 const whole=read?.state==='read'?read:null, shown=whole&&values(whole.current);
 const unread=read?.state==='unread'||whole!==null&&!shown, halfUnread=whole!==null&&!values(whole.previous);
 const at=(one?:SalesPeriod)=>one?.[part].state==='read'?one[part].at:null;
 return <FigureTile name={name} label={label} period={period} reading={reading} first={read===null} values={shown} alert={unread} wide={wide}
  note={read?.state==='no_app'?t('numbersNoSource'):unread?t('numbersUnread'):null} app={odoo} span={whole?.current} before={whole&&values(whole.previous)} beforeSpan={whole?.previous}
  at={oldest(at(whole?.current),at(whole?.previous))}>
  {rule&&<div className="kpi__delta">{rule}</div>}
  {whole||unread?<span className="kpi__acts">
   {(unread||halfUnread)&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(false)}>{t('tryAgain')}</button>}
   {shown&&name!=='revenue'&&<button type="button" className="link-btn" disabled={reading} onClick={()=>again(true)}>{t('numbersReadAgain')}</button>}{act}</span>:null}
 </FigureTile>;
}

// What one sale or one lead cost: only from the two Apps' whole readings of the same days (lib/numbers.mjs costEach).
function CostTile({name,label,period,spend,sales}:{name:'costPerSale'|'costPerLead',label:string,period:Period,spend:AppRead<AdSpend>,sales:AppRead<SalesRead>}) {
 const {t}=useI18n(); const sale=name==='costPerSale';
 const each=(when:'current'|'previous')=>{
  const span=sales.read?.state==='read'?sales.read[when]:null;
  return costEach(spend.read?.state==='read'?spend.read[when]:null,span&&{since:span.since,until:span.until,...(sale?span.sales:span.leads)});
 };
 const values=(one:CostEach)=>'why' in one?null:[{currency:one.currency,value:one.value,digits:moneyDigits(one.value)}];
 const now=each('current'),then=each('previous'); const span=sales.read?.state==='read'?sales.read:null;
 const why={unread:sale?'numbersCostSaleUnread':'numbersCostLeadUnread',none:sale?'numbersCostNoSales':'numbersCostNoLeads',currencies:sale?'numbersCostSaleCurrencies':'numbersCostLeadCurrencies'} as const;
 const first=spend.read===null||sales.read===null, shown=!first&&!('why' in now);
 return <FigureTile name={name} label={label} period={period} reading={spend.reading||sales.reading} first={first} values={first?null:values(now)} note={!first&&'why' in now?t(why[now.why]):null}
  app={t('numbersApps',metaAds,odoo)} span={shown?span?.current:null} wide={!sale} beforeSpan={shown?span?.previous:null} before={!('why' in then)?values(then):then.why==='none'?[]:then.why==='unread'?null:then.why}
  at={shown?oldest(now.at,'why' in then?null:then.at):null}/>;
}
