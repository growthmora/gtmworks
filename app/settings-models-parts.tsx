'use client';
import { readOrder } from '@/lib/read-order';
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { CompanyProviders, accountState } from './settings-providers';
import { MixtureOfAgents } from './settings-moa';
import { useZone } from './agent-made';
import { SubagentRouting } from './settings-subagent-routing';
import { AgentsStatus } from './settings-providers-status';
import { SpeechToText, DefaultModel, FallbackModel, ImagesMadeWith, SideJobs, EachAgent, DefaultEffort, fallbackKey, type CompanyImages, type GroupOf } from './settings-models';
import type { CompanyKeysOut, CompanySignIns } from '@/lib/company-sign-in.mjs';
import { goodInShape, waitingInShape } from '@/lib/settings-part-good.mjs';
import { agentsAnswering } from '@/lib/agents-answering.mjs';
import type { ModelsData, SpeechData } from './settings-models';
import type { ProviderKeysData, ProviderModelsData } from './settings-providers';
import { answeringAccounts, entriesOf, knownProviders, providerName, textOf, usageOf, type KeysOut, type ProvidersUsage } from './settings-accounts';
import { partUrl, useSettingsPart, type Asking } from './settings-part-read';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { withinLimit } from '@/lib/within-limit';
import { useSavedEach } from './settings-saved';
import { useVisitState } from './visit-state';
import { useSettingsRedraw } from './settings-redraw';
import { TryAgain } from './try-again';

type Part='signIns'|'keysOut'|'models'|'images'|'keys'|'providers'|'speech';
type Read<T>=Asking<T>;
// What each part reads. Whether a read of it is good is asked of the one definition the web process asks too
// (lib/settings-part-good.mjs, #2997): the shape a part comes back in when the Engine did not answer is a failed read,
// never a value to keep.
type Parts={signIns:CompanySignIns,keysOut:CompanyKeysOut,models:{models:ModelsData|null},images:CompanyImages,keys:ProviderKeysData|null,providers:ProviderModelsData|null,speech:SpeechData};
const good=<P extends Part>(part:P)=>(data:Parts[P])=>goodInShape(part,data);
// A good read that says the Engine is stopped or the choices are unread is asked again while the tab is open (#3109).
const waiting=<P extends Part>(part:P)=>(data:Parts[P])=>waitingInShape(part,data);

// One part, read by the browser after the section is drawn (app/settings-part-read.ts). `asked` is when the Settings page was
// last drawn on the server: a save that draws it again (router.refresh) reads every part again.
const usePart=<P extends Part>(company:string,part:P,asked:number):Read<Parts[P]>=>useSettingsPart(partUrl(company,part),asked,good(part),waiting(part));

/** The Providers' usage as the Engine answers it now, or null when it gave none; it throws when it is let go or past its
 * limit, which is counted from its turn in the queue. `take` counts both as no answer. */
const readUsage=(company:string,asked:AbortSignal)=>settingsReads(()=>withinLimit(asked,async signal=>{
 const response=await fetch(partUrl(company,'models'),{cache:'no-store',signal});
 if(!response.ok) return null;
 const body=await response.json() as {data?:unknown,readAt?:number,partial?:boolean}|null;
 if(!body||typeof body.readAt!=='number'||body.partial===true||!goodInShape('models',body.data)) return null;
 return {company,usage:(body.data as {models:ModelsData}).models.usage??null,readAt:body.readAt};
}),asked);

const Line=({children}:{children:ReactNode})=><div className="panel-card"><p className="panel-empty">{children}</p></div>;

// Settings › Providers (#791, ADR 0030, redesigned by #2705): drawn at once with what gtmworks stores (the Providers'
// names and order), and each part the Engine backs filled in by its own read. Three parts, in this order: whether the
// Agents can answer (app/settings-providers-status.tsx), the connected accounts (app/settings-providers.tsx) and the
// models and settings, each a closed row (app/settings-models.tsx). A part still on its first read says so; one whose
// read fails keeps its last good read and says it is being read again, or with none shows its own line, and the other
// parts stay as they are.
export function ModelsParts({company,companyName,owner,names,order,defaultEffort,asked}:{company:string,companyName:string,owner:boolean,names:Record<string,string>,order:ComponentProps<typeof CompanyProviders>['order'],defaultEffort:string,asked:number}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw(); const zone=useZone();
 // Asked in the order a person waits on them (#3216): the browser sends four reads at once, and each Provider's models
 // fill in an account's inline details when they arrive, so they are asked last and never hold a place the controls wait on.
 const signIns=usePart(company,'signIns',asked);
 const keys=usePart(company,'keys',asked);
 const models=usePart(company,'models',asked);
 // Usage can be asked again on its own (#4159): the Engine answers its model list from its cache while it starts a refresh
 // behind it, so a press reads now and once more a few seconds later to pick up what the first read started. It only reads.
 const [usageRead,setUsageRead]=useState<{company:string,usage:ProvidersUsage|null,readAt:number}|null>(null);
 const [refreshingUsage,setRefreshingUsage]=useState(false); const [usageReads]=useState(readOrder);
 // The page's visit: leaving it ends the read a refresh has out, and its wait between the two (#5041).
 const visit=useRef<AbortController|null>(null);
 useEffect(()=>{ const here=visit.current=new AbortController(); return ()=>here.abort(); },[]);
 const refreshUsage=async()=>{
  const left=visit.current?.signal;
  if(refreshingUsage||!left) return;
  setRefreshingUsage(true);
  const first=await usageReads.take(signal=>readUsage(company,signal),left);
  if(left.aborted) return;
  if(first?.answer) setUsageRead(first.answer);
  await new Promise<void>(resolve=>{ const id=setTimeout(resolve,4000); left.addEventListener('abort',()=>{ clearTimeout(id); resolve(); },{once:true}); });
  if(left.aborted) return;
  const second=await usageReads.take(signal=>readUsage(company,signal),left);
  if(left.aborted) return;
  if(second?.answer) setUsageRead(second.answer);
  setRefreshingUsage(false);
 };
 const speech=usePart(company,'speech',asked);
 // What the Agents make images with is a part of its own, so no model waits for it (#4510). It is asked beside the others and
 // gtmworks's plugin answers its routes after every other one (profile_reads.py LAST). Asked behind them here too, its row said
 // "Reading…" until Mixture of Agents, or every refresh of a part already shown, had been read as well (#4749). It goes before the
 // Providers' models: its row says "Reading…" on the closed screen, and they show only inside an account's details.
 const images=usePart(company,'images',asked);
 const providers=usePart(company,'providers',asked);
 // The keys' quota is its own read, asked behind the screen's controls (#3884): the sign-ins and keys draw the accounts and
 // the status, while each Agent's pool and model list fill the quota in afterwards. A sign-in read that carries the quota
 // (the kept read of an older page) uses it as before; a sign-in read whose pool could not be read is still a whole read,
 // and only the quota is then read again, on its own (#2997): the sign-ins show while it is, and no read is asked for it
 // otherwise. One in which only some Agent's own pool was unread (`agentsUnread`, #3430) is read again the same way, so
 // that Agent is read once its pool answers.
 const subs=signIns.data;
 const poolUnread=!!subs&&!subs.noEngine&&subs.signIns!=null&&(subs.keysOut==null||subs.agentsUnread===true);
 const quota=useSettingsPart<CompanyKeysOut>(poolUnread?partUrl(company,'keysOut'):null,asked,good('keysOut'),waiting('keysOut'),true);
 // The quota's reads of this drawing, the sign-ins' and each of the quota's own, the newer first (#3435, #3442). The
 // quota's own counts once it was read for this drawing: one kept from before, shown while it is asked again, is no answer
 // over the sign-ins'. Its keys are the newest read's. Each Agent keeps its latest known answer of any of them: every
 // quota read of this drawing is kept by Agent as it lands, so a read that could not read one Agent's pool takes nothing
 // from it, and an older read's answer never comes back over a newer one.
 type Answer={entry:Record<string,string|null>,at:number};
 const fresh=poolUnread&&quota.asked===asked&&quota.data?.keysOut!=null?{read:quota.data,at:quota.readAt}:null;
 const [answers,setAnswers]=useState<{drawn:number,at:number,by:Record<string,Answer>}>({drawn:asked,at:0,by:{}});
 const fold=(by:Record<string,Answer>,read:CompanyKeysOut|null|undefined,at:number)=>{
  const next={...by};
  for(const [id,entry] of Object.entries(read?.agentsOut??{})) if(entry!=null&&!(next[id]?.at>at)) next[id]={entry,at};
  return next;
 };
 // A new drawing starts again; a quota read of this drawing not yet kept is kept now (React's state from a render).
 if(answers.drawn!==asked) setAnswers({drawn:asked,at:0,by:{}});
 else if(fresh&&fresh.at>answers.at) setAnswers({drawn:asked,at:fresh.at,by:fold(answers.by,fresh.read,fresh.at)});
 const quotaReads=[...subs?.keysOut!=null?[{read:subs as CompanyKeysOut,at:signIns.readAt}]:[],...fresh?[fresh]:[]].sort((one,other)=>other.at-one.at);
 const keysOut=quotaReads[0]?.read.keysOut??null;
 // What each Agent's own pool found out (#3406): its latest known answer, else null for an Agent a read named unread.
 const known=quotaReads.reduce((by,{read,at})=>fold(by,read,at),answers.drawn===asked?answers.by:{});
 const named=new Set([...Object.keys(known),...quotaReads.flatMap(({read})=>Object.keys(read.agentsOut??{}))]);
 const agentsOut=quotaReads.some(({read})=>read.agentsOut)||Object.keys(known).length?Object.fromEntries([...named].map(id=>[id,known[id]?.entry??null])):null;
 // The quota is not known now while it is unread, or while its last read failed and the sign-ins say nothing of it (#3109).
 // When the sign-ins carry no quota (#3884) its first read is only on its way: that is no failure, and no line to read again.
 const carried=subs!=null&&'keysOut' in subs;
 const quotaUnread=poolUnread&&(carried?(keysOut===null||quota.state==='failed'&&subs?.keysOut==null):quota.state==='failed'&&keysOut===null);
 // Until that first read answers for this drawing, the keys are being checked, not unsure (#4660).
 const quotaReading=poolUnread&&!carried&&keysOut===null&&quota.state!=='failed'&&quota.asked!==asked;
 const quotaNow:KeysOut=quotaReading?'reading':keysOut;
 const again=(read:Read<unknown>)=>read.state==='failed'&&read.kept?<p className="set-hint" role="status"><span>{t('settingsPartReadAgain')}</span> <TryAgain again={read.again} asking={read.asking}/></p>:null;
 // The list needs the sign-ins and the keys; each Provider's models fill in its details when they arrive.
 const listed=signIns.data!==undefined&&keys.data!==undefined||signIns.state==='failed'||keys.state==='failed';
 const subscriptions={available:subs?.profiles!=null,signIns:subs?.signIns??null,accounts:subs&&'accounts' in subs?subs.accounts??null:null,keysOut:quotaNow,noEngine:subs?.noEngine===true};
 const choices=models.kept?models.data?.models??null:null;
 const agents=choices?.agents??[];
 const limits=choices?.limits??null;
 const refreshed=usageRead&&usageRead.company===company&&usageRead.readAt>=models.readAt?usageRead:null;
 const usage=refreshed?refreshed.usage:choices?.usage??null;
 const usageReadAt=refreshed?refreshed.readAt:models.readAt;
 const keyRows=keys.data?.keys??null;
 const entries=entriesOf(t,subscriptions.signIns,subscriptions.accounts,keyRows,names,order??{},quotaNow);
 // Each Agent's model and Fallback as held now: the Engine's read, or a save made since (app/settings-saved.ts).
 const heldModels=useSavedEach(agents.map(agent=>({key:`model:${company}:${agent.id}`,server:{model:agent.model} as {model:string|null}})),models.readAt);
 const heldFallbacks=useSavedEach(agents.map(agent=>({key:fallbackKey(company,agent.id),server:agent.fallback??null as {model:string|null}|null})),models.readAt);
 // Whether the Agents can answer: drawn once the accounts and the Agents are read; a read that failed with nothing kept
 // is an account whose state is not known.
 // An account read that failed since, its kept read still drawn, is not known now either (the account cannot be reached).
 const accountsKnown=!!subscriptions.signIns&&!!keyRows&&!subscriptions.noEngine&&signIns.state!=='failed'&&keys.state!=='failed'&&!quotaUnread;
 const held=agents.map((agent,at)=>({id:agent.id,name:agent.name,model:heldModels[at].model,fallback:heldFallbacks[at],
  // An Agent the quota read did not name (one added since, #3430) is not sure: another Agent's pool says nothing of its key.
  ...agentsOut?{keysOut:Object.hasOwn(agentsOut,agent.id)?agentsOut[agent.id]:null}:{}}));
 // A models read that failed since, its kept read still drawn, says nothing of now: an Agent's model, its Fallback or a
 // provider's reset time may have changed, so whether they answer is not known either.
 const modelsKnown=!!choices&&models.state!=='failed';
 const answering=choices&&listed?agentsAnswering({agents:held,
  accounts:accountsKnown&&modelsKnown?answeringAccounts(entries):null,known:knownProviders(keyRows),limits,options:choices.default.options}):null;
 // The dialog the status part opens on a provider whose account was removed, and the inline account it brings into view.
 // A save draws the section again from the server, which may mount the list anew (the redraw keeps the dialog, #3160):
 // the dialog open stays open.
 const [adding,setAdding]=useVisitState<string|null|false>(`pv-adding:${company}`,false);
 const openAccount=(provider:string)=>{ const entry=entries.find(found=>found.provider===provider); if(entry) document.getElementById(`pv-d-${entry.id}`)?.scrollIntoView?.({block:'start'}); else if(owner) setAdding(provider); };
 const nameOf=(provider:string|null)=>providerName(t,provider,entries,keyRows,choices?.default.options?.find(option=>option.provider===provider)?.providerName);
 // Each picker's group: the account's name and its state, working accounts first.
 const groupOf:GroupOf=(provider,name)=>{
  const found=entries.filter(entry=>entry.provider===provider);
  const shown=found.find(entry=>entry.on&&entry.out===false)??found[0];
  const state=shown?accountState(t,shown,limits,signIns.readAt,usageOf(shown,entries,usage)):null;
  return {name:providerName(t,provider,entries,keyRows,name),state:state?textOf(state,zone):'',dot:state?.dot==='out'?'part':state?.dot??'',rank:!state?2:state.dot===''?0:state.dot==='part'||shown?.reading?1:3};
 };
 const list=listed?<CompanyProviders company={company} companyName={companyName} owner={owner} keys={keys.data??null} models={providers.data??null} names={names} order={order}
  subscriptions={subscriptions} agents={held} agentsKnown={modelsKnown&&accountsKnown} limits={limits} usage={usage} usageReadAt={usageReadAt}
  refreshingUsage={refreshingUsage} onRefreshUsage={()=>{ void refreshUsage(); }} answeredAt={signIns.readAt} unsureSaid={answering?.state==='unknown'}
  adding={adding} onAdding={setAdding}/>:<Line>{t('settingsPartReading')}</Line>;
 return <>
  <AgentsStatus company={company} owner={owner} answering={answering} unread={!choices&&models.state==='failed'} agents={agents} readAt={models.readAt} providerName={nameOf}
   keyed={provider=>!!provider&&!entries.some(entry=>entry.provider===provider&&entry.kind==='subscription')&&!!keyRows?.some(row=>row.provider===provider)}
   checkedAt={signIns.readAt} check={()=>redraw.inPlace()} openAccount={openAccount}
   addAccount={owner&&!entries.length?()=>setAdding(null):null}/>
  {/* A Company whose Engine is made says, even before any read was good, that it is being read again (#2610). */}
  {list}{again(signIns)??(listed&&(signIns.state==='failed'||quotaUnread)&&!subs?.noEngine?<p className="set-hint" role="status" id="pv-read-again"><span>{t('settingsPartReadAgain')}</span> <TryAgain again={()=>{ signIns.again(); quota.again(); }} asking={signIns.asking||quota.asking}/></p>:null)??again(keys)??again(providers)}
  <section className="dp-sec" aria-labelledby="md-h-settings" id="md-settings"><h4 className="dp-label" id="md-h-settings"><span>{t('settingsModelsAndSettings')}</span></h4>
   <div className="panel-card md-rows">
    {choices?<>
     <DefaultModel company={company} owner={owner} agents={agents} options={choices.default.options} readAt={models.readAt} groupOf={groupOf}/>
     <FallbackModel company={company} owner={owner} agents={agents} options={choices.default.options} readAt={models.readAt} groupOf={groupOf}/>
    </>:<p className="panel-empty"><span>{t(models.state==='reading'?'settingsPartReading':'settingsModelsUnread')}</span>{models.state!=='reading'&&<> <TryAgain again={models.again} asking={models.asking}/></>}</p>}
    <DefaultEffort company={company} owner={owner} effort={defaultEffort} agents={agents} readAt={asked}/>
    {speech.data!==undefined||speech.state==='failed'?<SpeechToText company={company} owner={owner} data={speech.data??{provider:null,keys:null,missing:null}} readAt={speech.readAt}/>:<p className="panel-empty">{t('settingsPartReading')}</p>}
    {choices?<>
     <SideJobs company={company} owner={owner} agents={agents} jobs={choices.sideJobs?.jobs??null} options={choices.default.options} readAt={models.readAt}/>
     <MixtureOfAgents company={company} owner={owner} options={choices.default.options} asked={asked}/>
     <ImagesMadeWith company={company} owner={owner} agents={agents} images={images.data??null} reading={images.data===undefined&&images.state!=='failed'} readAt={images.readAt}/>
     <EachAgent company={company} owner={owner} models={choices} readAt={models.readAt} asked={asked}/>
     <SubagentRouting company={company}/>
    </>:null}
   </div>
   {again(models)}{again(speech)}
  </section>
 </>;
}
