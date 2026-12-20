'use client';
import { useI18n } from '@/lib/i18n-client';
import { offeredPersonalities } from '@/lib/personalities.mjs';
import { usePart } from './agent-details-parts';
import { savedToast, send, useSave } from './settings-saved';
import { toast } from './toast';

// An Agent's personality, its time zone and how it keeps a long chat or job going (#3707; design-reference-layout/app/
// agent-settings.js, "How it works" Personality, "Thinking" Its time zone, "Conversations" Compress, and the Advanced
// tab's "Context and cost"): the Engine's own keys of the Agent's profile, read for every Member who sees the Agent
// through the read of its listed settings (GET /api/agent-settings) and changed by an Administrator through the one write
// path for an Engine setting (POST /api/agent-settings, lib/engine-settings.mjs), each saved as it changes and logged.
// gtmworks keeps nothing of them. The values each choice offers are the bounds that list checks again on the server.
type Setting={key:string,value:unknown,choices?:unknown};
type Loaded={own:boolean,settings:Setting[]|null,readAt:number};
const loadedOf=(body:unknown):Loaded|null=>{
 const read=body as {agents?:{own?:unknown,settings?:unknown}[]|null,readAt?:unknown}|null;
 const agent=read?.agents?.[0]; if(!agent) return null;
 return {own:agent.own===true,settings:Array.isArray(agent.settings)?agent.settings as Setting[]:null,readAt:typeof read?.readAt==='number'?read.readAt:Date.now()};
};
const keys={personality:'display.personality',zone:'timezone',compress:'compression.enabled',compressAt:'compression.threshold',
 cache:'prompt_caching.cache_ttl',output:'tool_output.max_bytes',loopStop:'tool_loop_guardrails.hard_stop_enabled'} as const;
type Key=keyof typeof keys;
const compressAt=[0.5,0.75,0.85,0.95];
const caches=[['5m','workingCache5m'],['1h','workingCache1h'],['auto','workingCacheAuto'],['off','workingCacheOff']] as const;
const outputs=[20000,50000,100000,200000];
const outputDefault=50000;
const refusalWords=(error:string)=>error==='settingNotAllowed'?'workingAdminOnly':error==='settingAgentShared'?'workingShared':'workingFailed';
// A value the profile holds that the choices do not offer (set in Advanced or by its own chat) stays a choice, so the
// control shows what the Engine holds.
const withHeld=<T,>(choices:T[],held:T|null)=>held!==null&&!choices.includes(held)?[...choices,held]:choices;

// A personality's name and what it does: one the tab offers in the Company's words, any other (given in a chat with
// /personality, or one its profile defines) by its own name.
function PersonalityWords({value}:{value:string}) {
 const {t}=useI18n();
 const offered=(offeredPersonalities as readonly string[]).includes(value);
 return <><span className="ag-choice__t">{offered?t(`workingPers_${value}`):<bdi>{value}</bdi>}</span>
  <span className="ag-choice__d">{offered?t(`workingPers_${value}D`):t('workingPersOtherD')}</span></>;
}

export function AgentWorking({company,agent,name,owner}:{company:string,agent:string,name:string,owner:boolean}) {
 const {t}=useI18n();
 const [read]=usePart(`/api/agent-settings?company=${company}&agent=${agent}`,loadedOf);
 if(read.state==='loading') return <p className="panel-empty" aria-busy="true">{t('workingReading')}</p>;
 const loaded=read.state==='found'?read.value:null;
 if(!loaded?.settings) return <div className="panel-card"><p className="panel-empty">{t('workingUnread')}</p></div>;
 return <Working company={company} agent={agent} name={name} settings={loaded.settings} readAt={loaded.readAt} owner={owner} own={loaded.own}/>;
}

function Working({company,agent,name,settings,readAt,owner,own}:{company:string,agent:string,name:string,settings:Setting[],readAt:number,owner:boolean,own:boolean}) {
 const {t,locale}=useI18n();
 const setting=(key:Key)=>settings.find(each=>each.key===keys[key]);
 const of=<T,>(key:Key,type:'string'|'number'|'boolean')=>{ const value=setting(key)?.value; return typeof value===type?value as T:null; };
 const held=(key:Key)=>`working:${company}:${agent}:${key}`;
 const personality=useSave<string|null>(held('personality'),of<string>('personality','string')??'',readAt);
 const zone=useSave<string|null>(held('zone'),of<string>('zone','string'),readAt);
 const compress=useSave<boolean|null>(held('compress'),of<boolean>('compress','boolean'),readAt);
 const threshold=useSave<number|null>(held('compressAt'),of<number>('compressAt','number'),readAt);
 const cache=useSave<string|null>(held('cache'),of<string>('cache','string'),readAt);
 const output=useSave<number|null>(held('output'),of<number>('output','number'),readAt);
 const loopStop=useSave<boolean|null>(held('loopStop'),of<boolean>('loopStop','boolean'),readAt);
 const canChange=owner&&own;
 const one=async<T,>(saved:ReturnType<typeof useSave<T>>,key:Key,value:T,label:string)=>{
  if(!canChange) return;
  const answer=await saved.save(value,()=>send('/api/agent-settings',{company,agent,setting:keys[key],value}));
  if(answer.newest&&answer.ok) savedToast(t,answer,t('workingSaved',name,label));
  if(answer.newest&&!answer.ok) toast(t(refusalWords(answer.error)),{icon:'shield'});
 };
 const zones=(()=>{ const choices=setting('zone')?.choices; return Array.isArray(choices)?choices.filter((each):each is string=>typeof each==='string'&&each!==''):[]; })();
 const number=(value:number)=>value.toLocaleString(locale);
 const people=withHeld<string>([...offeredPersonalities],personality.value);
 return <>
  <section className="dp-sec ag-working" aria-labelledby="aw-pers-h">
   <h5 className="dp-label" id="aw-pers-h"><span>{t('workingPersonality')}</span></h5>
   <p className="ag-note">{t('workingPersonalitySub')}</p>
   {/* A Role that cannot change it reads the one it has as text, as every other choice of an Agent's page reads for it
       (#615): a list of choices it cannot press would only say what it may not do. */}
   {canChange?<div className="ag-choices is-3" role="radiogroup" aria-labelledby="aw-pers-h" aria-busy={personality.saving||undefined}>
    {people.map(value=><button key={value||'none'} type="button" role="radio" id={`aw-pers-${value||'none'}`} className="ag-choice" aria-checked={personality.value===value}
      onClick={()=>{ if(value!==personality.value) void one(personality,'personality',value,t('workingPersonality')); }}>
      <PersonalityWords value={value}/></button>)}
   </div>
   :personality.value!==null&&<ul className="panel-card"><li className="panel-row" id="aw-pers-val"><span className="panel-row__text ag-choice"><PersonalityWords value={personality.value}/></span></li></ul>}
  </section>
  <section className="dp-sec ag-working" aria-labelledby="aw-tz-h">
   <h5 className="dp-label" id="aw-tz-h"><span>{t('workingTimeZoneTitle')}</span></h5>
   <ul className="panel-card">
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="aw-tz">{t('workingTimeZone')}</label><span className="panel-row__d" id="aw-tz-d">{t('workingTimeZoneD')}</span></span>
     <select className="set-input" id="aw-tz" dir="ltr" value={zone.value??''} aria-describedby="aw-tz-d" disabled={!canChange||zone.value===null||!zones.length} aria-busy={zone.saving||undefined}
      onChange={event=>void one(zone,'zone',event.target.value,t('workingTimeZone'))}>
      {!zone.value&&<option value="" disabled>{t('workingTimeZoneUnset')}</option>}
      {withHeld(zones,zone.value||null).map(each=><option key={each} value={each}>{each}</option>)}
     </select>
    </li>
   </ul>
  </section>
  <section className="dp-sec ag-working" aria-labelledby="aw-ctx-h">
   <h5 className="dp-label" id="aw-ctx-h"><span>{t('workingContext')}</span></h5>
   <p className="ag-note">{t('workingContextSub')}</p>
   <ul className="panel-card">
    <li className="panel-row">
     <span className="panel-row__text"><span className="panel-row__t" id="aw-compress-t">{t('settingCompressionOn')}</span><span className="panel-row__d" id="aw-compress-d">{t('workingCompressOnD')}</span></span>
     <button type="button" className="switch" role="switch" id="aw-compress" aria-checked={compress.value===true} aria-labelledby="aw-compress-t" aria-describedby="aw-compress-d"
      aria-busy={compress.saving||undefined} disabled={!canChange||compress.value===null} onClick={()=>one(compress,'compress',compress.value!==true,t('settingCompressionOn'))}/>
    </li>
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="aw-compress-at">{t('settingCompressionAt')}</label></span>
     <select className="set-input" id="aw-compress-at" value={threshold.value===null?'':String(threshold.value)} disabled={!canChange||threshold.value===null||compress.value===false}
      aria-busy={threshold.saving||undefined} onChange={event=>one(threshold,'compressAt',Number(event.target.value),t('settingCompressionAt'))}>
      {threshold.value===null&&<option value="">{t('workingReading')}</option>}
      {withHeld(compressAt,threshold.value).map(each=><option key={each} value={String(each)}>{each===0.5?t('workingCompressAtHalf'):t('workingCompressAt',number(Math.round(each*100)))}</option>)}
     </select>
    </li>
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="aw-cache">{t('settingPromptCache')}</label><span className="panel-row__d" id="aw-cache-d">{t('workingCacheD')}</span></span>
     <select className="set-input" id="aw-cache" value={cache.value??''} aria-describedby="aw-cache-d" disabled={!canChange||cache.value===null} aria-busy={cache.saving||undefined}
      onChange={event=>one(cache,'cache',event.target.value,t('settingPromptCache'))}>
      {cache.value===null&&<option value="">{t('workingReading')}</option>}
      {caches.map(([value,words])=><option key={value} value={value}>{t(words)}</option>)}
      {cache.value!==null&&!caches.some(([value])=>value===cache.value)&&<option value={cache.value}>{cache.value}</option>}
     </select>
    </li>
    <li className="panel-row ag-pick">
     <span className="panel-row__text"><label className="panel-row__t" htmlFor="aw-output">{t('settingToolOutput')}</label><span className="panel-row__d" id="aw-output-d">{t('workingToolOutputD')}</span></span>
     <select className="set-input" id="aw-output" value={output.value===null?'':String(output.value)} aria-describedby="aw-output-d" disabled={!canChange||output.value===null} aria-busy={output.saving||undefined}
      onChange={event=>one(output,'output',Number(event.target.value),t('settingToolOutput'))}>
      {output.value===null&&<option value="">{t('workingReading')}</option>}
      {withHeld(outputs,output.value).map(each=><option key={each} value={String(each)}>{t(each===outputDefault?'workingToolOutputDefault':'workingToolOutputChoice',number(each))}</option>)}
     </select>
    </li>
    <li className="panel-row">
     <span className="panel-row__text"><span className="panel-row__t" id="aw-loop-t">{t('settingLoopStop')}</span><span className="panel-row__d" id="aw-loop-d">{t('workingLoopStopD')}</span></span>
     <button type="button" className="switch" role="switch" id="aw-loop" aria-checked={loopStop.value===true} aria-labelledby="aw-loop-t" aria-describedby="aw-loop-d"
      aria-busy={loopStop.saving||undefined} disabled={!canChange||loopStop.value===null} onClick={()=>one(loopStop,'loopStop',loopStop.value!==true,t('settingLoopStop'))}/>
    </li>
   </ul>
   {!owner&&<p className="ag-note" id="aw-owner">{t('workingAdminOnly')}</p>}
   {owner&&!own&&<p className="ag-note">{t('workingShared')}</p>}
  </section>
 </>;
}
