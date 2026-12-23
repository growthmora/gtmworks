'use client';
import { useState, type ReactNode } from 'react';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { settingsHref, usageTotals, usageModels, usageDays, usageApiCalls, usageSkills, usageTools, usageHours, usageBusiestHour, usageStreak, usageHeaviest, usageEmpty, usageRead, usageMoney } from '@/lib/settings-sections.mjs';
import { knowledgeBlocks } from '@/lib/company-knowledge.mjs';
import type { UsageRow } from '@/lib/company-app-items';
import type { CompanyLearning } from '@/lib/company-learning.mjs';
import type { CompanySkillPage } from '@/lib/company-skill-page.mjs';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import { AgentsOlder } from './agents-older';
import { useSettingsRedraw } from './settings-redraw';
import { Head, Label } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { PersonFace } from './person-face';
import { LearningSection } from './settings-learning';
import { SkillPage } from './settings-skill-page';
import { RoutinesSection } from './settings-routines';
import { KnowledgeEditedAt, KnowledgeEditor } from './settings-lazy';
import { UsageTable, UsageModels, UsageDays, UsageKinds, UsageSkills, UsageTools } from './usage-tables';
import { partUrl, useSettingsPart, foundRead as found, firstReading as reading, PartReading as ReadingLine } from './settings-part-read';

// The parts of Settings' Company sections that the Engine backs (#898, ADR 0030): the work sandbox's state, usage,
// learning and a learned Skill's page, Routines and the Company knowledge text. Each section is drawn at once from what
// gtmworks stores, and each part fills in when its own read lands (app/settings-part-read.ts), keeping its last good read
// when the Engine does not answer.
const always=()=>true;
const noRoutines:AgentRoutines[]=[];

// The Company's work sandbox not answering (#398): one plain state in the existing notice style, and no control. The
// Engine itself not answering leaves this unread; the models section names that.
export function SandboxNote({company,asked}:{company:string,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<{state:string}>(partUrl(company,'sandbox'),asked,always);
 return read.data?.state==='notRunning'?<p className="ro-note sov-warn" role="note" id="co-sandbox"><SettingsIcon name="shield"/><span>{t('workSandboxNotRunning')}</span></p>:null;
}

// The token use and cost of the period, from each Company's Agents' profiles (#347, #32, #3369): the Owner and the
// Managers see every Company they manage. The Engine's estimate is shown in dollars, in total and per day, and each
// model's own beside its count; its sum can pass the totals because Hermes counts auxiliary use there too, which the
// line under the per-model table says.
export function UsagePart({slug,company,period,asked}:{slug:string,company:string,period:7|30|90,asked:number}) {
 const {t,locale}=useI18n();
 const read=useSettingsPart<UsageRow[]>(partUrl(company,'usage',{period:String(period)}),asked,usageRead);
 const rows=read.data??[];
 const seg=<div className="segmented use-seg" role="group" aria-label={t('settingsPeriod')}>{([[7,'settingsLast7'],[30,'settingsLast30'],[90,'settingsLast90']] as const).map(([days,label])=><Link key={days} replace href={settingsHref(slug,'usage',days===30?{period:'30'}:days===90?{period:'90'}:{})} aria-pressed={period===days} id={`use-p-${days}`}>{t(label)}</Link>)}</div>;
 const head=<Head title={t('usage')} info={t('settingsUsageSub')} extra={seg}/>;
 if(reading(read)) return <>{head}<ReadingLine/></>;
 return <>{head}
  {/* The Engine not answering keeps the last good read on the page and says it is read again (#900). */}
  {read.state==='failed'&&read.kept&&<p className="set-hint" role="status">{t('settingsPartReadAgain')}</p>}
  {usageEmpty(rows)?<div className="panel-card"><p className="panel-empty">{t('usageNone')}</p></div>:<UsageSection t={t} locale={locale} company={company} rows={rows}/>}</>;
}

// The Usage section's figures, drawn from one period's rows: the total, the Engine's per-day cost, each Agent's and each
// model's share (#3369). It is apart from UsagePart's read so a test draws it as the page does.
export function UsageSection({t,locale,company,rows}:{t:ReturnType<typeof useI18n>['t'],locale:string,company:string,rows:UsageRow[]}) {
 const totals=usageTotals(rows,company);
 const models=usageModels(rows,company);
 const days=usageDays(rows,company);
 const apiCalls=usageApiCalls(rows,company);
 const skills=usageSkills(rows,company);
 const tools=usageTools(rows,company);
 const heaviest=usageHeaviest(rows,company);
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 // A profile two Agents share is one row with both names, as the reference names each Agent on the profile.
 const heaviestName=heaviest?new Intl.ListFormat(locale,{type:'unit'}).format(heaviest.agents.map(agent=>agent.name)):'—';
 const kpi=(label:string,value:ReactNode,note?:ReactNode)=><div className="kpi"><span className="kpi__label">{label}</span><span className="kpi__val num">{value}</span>{note&&<span className="kpi__note">{note}</span>}</div>;
 const actual=totals.actual!==null&&totals.actual>0?t('usageActualNote',usageMoney(totals.actual,locale)):undefined;
 return <>
  <div className="kpis use-kpis">{kpi(t('settingsTokens'),count(totals.tokens))}{kpi(t('usageApiCalls'),apiCalls===null?t('unavailable'):count(apiCalls))}{kpi(t('usageCost'),totals.cost===null?t('unavailable'):usageMoney(totals.cost,locale),actual)}{kpi(t('usageSessions'),count(totals.sessions))}{kpi(t('usageHeaviest'),<bdi>{heaviestName}</bdi>)}</div>
  <p className="set-hint use-estimate">{t('usageEngineEstimate')}</p>
  {/* The count is every Engine session of the profile (#3404): a Task's and a Routine's run, the team chat and the private
      Conversations, so it is named for all of them and says so. */}
  <p className="set-hint use-sessions">{t('usageSessionsNote')}</p>
  <section className="dp-sec" aria-labelledby="use-h"><Label id="use-h">{t('settingsPerAgent')}</Label>
   <div className="sov-ta"><UsageTable t={t} locale={locale} rows={rows}/></div></section>
  {/* Each Agent's tokens by kind of work, from the Engine's own session source (#3996). */}
  <section className="dp-sec" aria-labelledby="use-h-kind"><Label id="use-h-kind">{t('usageByKind')}</Label>
   <UsageKinds t={t} locale={locale} rows={rows} company={company}/></section>
  {/* The Engine's use day by day, as its own daily rows answer it (#3369, #3996). */}
  {days&&days.length>0&&<section className="dp-sec" aria-labelledby="use-h-day"><Label id="use-h-day">{t('usagePerDay')}</Label>
   <div className="sov-ta"><UsageDays t={t} locale={locale} days={days}/></div></section>}
  {/* The Skills and tools the Engine counted in the period (#3996). */}
  {skills&&<section className="dp-sec" aria-labelledby="use-h-skill"><Label id="use-h-skill">{t('usageTopSkills')}</Label>
   <div className="sov-ta"><UsageSkills t={t} locale={locale} skills={skills}/></div></section>}
  {tools&&<section className="dp-sec" aria-labelledby="use-h-tool"><Label id="use-h-tool">{t('usageTopTools')}</Label>
   <div className="sov-ta"><UsageTools t={t} locale={locale} tools={tools}/></div></section>}
  {/* Each model's own count and estimate, apart from the totals: Hermes merges auxiliary usage into these rows (#32), so
      the line under the table says why its sum can pass them (#3369). */}
  {models&&models.length>0&&<section className="dp-sec" aria-labelledby="use-h-model"><Label id="use-h-model">{t('settingsPerModel')}</Label>
   <div className="sov-ta"><UsageModels t={t} locale={locale} models={models}/></div>
   <p className="set-hint use-model-sum">{t('usageModelSum')}</p></section>}
  <UsageInsights t={t} locale={locale} company={company} rows={rows}/>
 </>;
}

// What each Agent learned (#28): the Agents the database holds (`stored`, drawn with the page), then the Skills the
// Engine's learning graph marks, from each Agent's own Engine profile. Every Agent learns by itself (#1483), so no mode
// is read. A read that fails leaves the service's own refusal on the page, never an empty list.
export function LearningPart({slug,company,canManage,stored,asked,readOnly}:{slug:string,company:string,canManage:boolean,stored:CompanyLearning|null,asked:number,readOnly?:string}) {
 const {t}=useI18n();
 const read=useSettingsPart<CompanyLearning>(partUrl(company,'learning'),asked,found);
 const data=read.data?.state==='found'?read.data:stored;
 return <LearningSection t={t} slug={slug} canManage={canManage} data={data??null} reading={reading(read)} readOnly={readOnly}/>;
}

// One learned Skill's page (#181); a Skill this person has no page for opens Learning instead.
export function SkillPagePart({slug,company,agent,skill,canManage,stored,asked}:{slug:string,company:string,agent:string,skill:string,canManage:boolean,stored:CompanyLearning|null,asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<CompanySkillPage|null>(partUrl(company,'skillPage',{agent,skill}),asked,always);
 if(reading(read)) return <><Head title={skill}/><ReadingLine/></>;
 return read.data?<SkillPage t={t} slug={slug} data={read.data}/>:<LearningPart slug={slug} company={company} canManage={canManage} stored={stored} asked={asked}/>;
}

// Every Routine of every Agent the reader sees (#31), read from each Agent's own Engine profile; gtmworks keeps no copy.
export function RoutinesPart({company,canManage,asked,agent,routine}:{company:string,canManage:boolean,asked:number,agent?:string,routine?:string}) {
 const {t}=useI18n();
 const [now]=useState(()=>new Date().toISOString());
 const read=useSettingsPart<{state:'found'|'noEngine'|'failed'|'invalid',agents:AgentRoutines[]|null}>(partUrl(company,'routines'),asked,data=>data?.state==='found'||data?.state==='noEngine');
 if(reading(read)) return <><Head title={t('settingsRoutines')} info={t('settingsRoutinesSub')}/><ReadingLine/></>;
 return <RoutinesSection company={company} state={read.data?.state??'failed'} agents={read.data?.agents??noRoutines} canManage={canManage} now={now} agent={agent} routine={routine}/>;
}

// The chosen part of the Company knowledge (#27): its text is the shared Skill company-knowledge in the Engine (#344),
// read here; who last edited it and the Agents that read it are the database's, drawn with the section. An unread part
// is never shown as empty: saving over it would replace text the editor never saw. When the Engine does not answer, the
// part says it cannot be read, with no editor, and the rest of Settings stays as it is (#630).
export function KnowledgeText({company,part,title,canManage,person,edit,agents,asked}:{company:string,part:string,title:string,canManage:boolean,person:string,edit:{actor_id?:string|null,actor_name:string|null,created_at:string}|null|false,agents:{id:string}[],asked:number}) {
 const {t}=useI18n();
 const read=useSettingsPart<{state:string,parts:Record<string,string>|null}>(partUrl(company,'knowledge'),asked,data=>data?.parts!=null);
 const article=(content:ReactNode)=><article className="know-page" aria-labelledby="know-h"><div className="know-page__top"><h4 className="know-page__h" id="know-h">{title}</h4></div>{content}</article>;
 if(reading(read)) return article(<ReadingLine/>);
 const parts=read.data?.parts;
 const body=parts?.[part]||'';
 // A last edit that cannot be read (`false`) leaves out only who made it.
 const editor=edit&&edit.actor_name||t('member');
 const content=!parts?<div className="panel-card"><p className="panel-empty know-unread">{t('knowUnread')}</p></div>:body?<>
  <p className="know-meta">{edit!==false&&<><PersonFace person={edit?edit.actor_id:null} name={editor}/>
   <span>{t('knowLastEdited')} <bdi>{editor}</bdi>{edit&&<> · <KnowledgeEditedAt at={edit.created_at}/></>}</span></>}
   {agents.length>0&&<>{edit!==false&&<span aria-hidden="true">·</span>}<span className="fstack" aria-hidden="true">{agents.map(agent=><AgentFace key={agent.id} agent={agent.id} size={18}/>)}</span>
    <span>{t('knowReadBy')} (<span className="num">{agents.length}</span>)</span></>}</p>
  <div className="know-body" dir="auto">{knowledgeBlocks(body).map((block,index)=>block.kind==='p'?<p key={index}>{block.text}</p>
   :<ul key={index} className="know-ul">{block.items.map((item,at)=><li key={at}>{item}</li>)}</ul>)}</div>
 </>:<p className="panel-empty know-empty">{t(canManage?'knowEmptyManage':'knowEmptyRead')}</p>;
 // Edit opens only on this visit's own read of the text, never on one kept from before it: a save replaces the part with
 // what the editor shows. An editor already open stays open when a read again fails, so its words are never lost (#1359).
 // A read kept while the page is read again after a save is from before it: Edit waits for the new one (#1924).
 return canManage&&parts?<KnowledgeEditor key={part} company={company} part={part} title={title} body={body} person={person} fresh={read.state==='read'&&read.asked===asked} readAt={read.readAt} asked={asked}>{content}</KnowledgeEditor>:article(content);
}


// Insights (#3707 closing slice, #4041): how the Agents worked beside what they cost, from the Engine's analytics and
// sessions: the tools they called and the Skills they viewed or changed, the hours they started in, and the days since
// a failed run, summed over the Company's profiles for the period.
function UsageInsights({t,locale,company,rows}:{t:ReturnType<typeof useI18n>['t'],locale:string,company:string,rows:UsageRow[]}) {
 const redraw=useSettingsRedraw();
 const tools=new Map<string,number>(); const skills=new Map<string,{views:number,edits:number}>();
 for(const row of rows) {
  if(row.company_id!==company) continue;
  for(const tool of row.tools??[]) tools.set(tool.tool,(tools.get(tool.tool)??0)+tool.count);
  for(const skill of row.skills??[]) { const seen=skills.get(skill.skill)??{views:0,edits:0}; seen.views+=skill.views; seen.edits+=skill.edits; skills.set(skill.skill,seen); }
 }
 const listed=[...tools.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const named=[...skills.entries()].sort((a,b)=>(b[1].views+b[1].edits)-(a[1].views+a[1].edits)||a[0].localeCompare(b[0]));
 const hours=usageHours(rows,company);
 const busiest=hours?usageBusiestHour(hours):null;
 const streak=usageStreak(rows,company);
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 const two=(value:number)=>String(value).padStart(2,'0');
 const max=listed[0]?.[1]??1;
 const maxHour=hours?Math.max(1,...hours):1;
 return <section className="dp-sec" aria-labelledby="use-h-insights"><Label id="use-h-insights" info={t('usageInsightsHint')}>{t('usageInsights')}</Label>
  {rows.some(row=>row.company_id===company&&row.older)&&<p className="set-hint"><AgentsOlder company={company} onUpdated={()=>redraw.inPlace()}/></p>}
  {!listed.length&&!named.length?<div className="panel-card"><p className="panel-empty">{t('usageInsightsNone')}</p></div>
   :<div className="panel-card use-insights">
    {listed.length>0&&<div role="group" aria-label={t('usageToolUse')}><p className="set-label">{t('usageToolUse')}</p>
     <ul className="ag-lines">{listed.slice(0,12).map(([name,calls])=><li key={name} className="panel-row">
      <span className="panel-row__text"><span className="panel-row__t"><code dir="ltr">{name}</code></span></span>
      <span className="panel-row__meta use-bar"><span className="st-bar-t" style={{width:`${Math.max(4,Math.round(calls/max*100))}%`}} aria-hidden="true"/><span>{t('usageInsightCalls',count(calls))}</span></span></li>)}</ul></div>}
    {hours&&busiest!==null&&<figure className="st-chart" aria-label={t('usageBusiestHoursLabel')}>
     <figcaption className="set-label">{t('usageBusiestHours')} <span className="muted">{t('usageBusiestAt',`${two(busiest)}:00–${two((busiest+1)%24)}:00`)}</span></figcaption>
     <div className="st-hours" role="group" aria-label={t('usageBusiestHoursLabel')}>{hours.map((runs,hour)=><span key={hour} className="st-hour" tabIndex={0} data-hour={hour}
      title={t('usageHourRuns',two(hour),count(runs))} aria-label={t('usageHourRuns',two(hour),count(runs))} style={{height:`${Math.max(2,Math.round(runs/maxHour*100))}%`}}/>)}</div>
     <div className="st-hours-x muted" aria-hidden="true">{t('usageHourTicks').split(' ').map(tick=><span key={tick}>{tick}</span>)}</div>
    </figure>}
    {named.length>0&&<div role="group" aria-label={t('usageSkills')}><p className="set-label">{t('usageSkills')}</p>
     <ul className="ag-lines">{named.slice(0,12).map(([name,use])=><li key={name} className="panel-row">
      <span className="panel-row__text"><span className="panel-row__t"><code dir="ltr">{name}</code></span></span>
      <span className="panel-row__meta">{t('usageInsightSkill',count(use.views),count(use.edits))}</span></li>)}</ul></div>}
    {streak&&<p className="set-hint use-streak">{streak.failedRun?t('usageInsightStreak',count(streak.days??0)):t('usageInsightNoFailedRun')}</p>}
   </div>}
 </section>;
}
