'use client';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { toast } from './toast';
import { holdSaved, savedAt, send, useSavedEach } from './settings-saved';
import { ArchiveConfirm } from './archive-confirm';

// A Company-wide setting is applied, not stored (spec #935; GLOSSARY: Fallback model, Default model): the Company
// section of the Fallback model (#937) and the default model (#938). Each Agent's profile holds its own
// value, read from the Engine; the section says whether they all hold one, or how many hold another. An Administrator
// picks a value and presses "Apply to every agent": when some Agent holds another value, or was not read, a confirmation
// names them and says they will be written over. After the apply, each Agent that was not written is named, and
// applying again tries it again. The picker starts on the value most Agents hold, the main Agent's first among equals
// (it is listed first). The look has no approved design (#937): each section's own rows, its primary button and the
// archive's confirmation. The section draws its own picker; this hook keeps what the Agents hold and the apply.

// `entries` are each Agent's held value under its own key (null: its profile could not be read), `valueOf` the value a
// held entry stands for and `heldFor` the entry a written Agent then holds. `request` is the one request that applies a
// value to every Agent; its answer names each Agent's outcome. `initial` is the value the picker starts on when no Agent
// holds one yet, for a section whose value has no None row (#1131).
type Outcome={agent?:unknown,name?:unknown,outcome?:unknown};
export type ApplyAgent={id:string,name:string};
export function useCompanyApply<T>({agents,entries,valueOf,heldFor,request,readAt,applied,initial=null}:{agents:ApplyAgent[],entries:{key:string,server:T|null}[],
 valueOf:(held:T)=>string|null,heldFor:(value:string|null)=>T,request:(value:string|null)=>Promise<Awaited<ReturnType<typeof send>>>,readAt:number,applied:string,initial?:string|null}) {
 const held=useSavedEach<T|null>(entries,readAt);
 // undefined: the Agent's profile could not be read now.
 const values=held.map(one=>one===null?undefined:valueOf(one));
 const common=mostHeld(values);
 const [picked,setPicked]=useState<string|null|undefined>(undefined);
 const value=picked===undefined?(common??initial):picked;
 const [confirming,setConfirming]=useState(false); const [applying,setApplying]=useState(false);
 const [error,setError]=useState(''); const [missed,setMissed]=useState<string[]>([]); const [missing,setMissing]=useState<string[]>([]);
 // The Agents read that hold another value than `of`; an Agent not read holds none known.
 const holdingOther=(of:string|null|undefined)=>agents.filter((_,index)=>values[index]!==undefined&&values[index]!==of);
 const unread=agents.filter((_,index)=>values[index]===undefined).map(agent=>agent.name);
 const another=holdingOther(value);
 const differ=holdingOther(common).length;
 const apply=async()=>{
  setConfirming(false); setApplying(true); setError(''); setMissed([]); setMissing([]);
  const sent=value;
  const answer=await request(sent);
  setApplying(false);
  if(!answer.ok) { setError(answer.error||'failed'); return; }
  const outcomes=Array.isArray(answer.data?.agents)?answer.data.agents as Outcome[]:[];
  const at=savedAt(answer);
  for(const row of outcomes) {
   const index=agents.findIndex(agent=>agent.id===row.agent);
   if((row.outcome==='written'||row.outcome==='unchanged')&&index>=0) holdSaved(entries[index].key,heldFor(sent),at);
  }
  // An Agent the Engine says cannot use the value now is its own line: it was not written, and applying again before its
  // key or sign-in is there would fail the same way.
  const missing=outcomes.filter(row=>row.outcome==='missing').map(row=>String(row.name||'')).filter(Boolean);
  const left=outcomes.filter(row=>!['written','unchanged','missing'].includes(String(row.outcome))).map(row=>String(row.name||'')).filter(Boolean);
  // While an Agent is left unwritten the picker keeps the value applied, so applying again retries that same value;
  // once every Agent holds it, the picker follows what the Agents hold again.
  setMissing(missing); setMissed(left); setPicked(left.length||missing.length?sent:undefined);
  if(!left.length&&!missing.length) toast(applied);
 };
 const press=()=>{ if(another.length||unread.length) setConfirming(true); else apply(); };
 return {value,pick:setPicked,common,differ,read:agents.length-unread.length,another,unread,applying,confirming,cancel:()=>setConfirming(false),apply,press,error,missed,missing};
}
export type CompanyApply=ReturnType<typeof useCompanyApply>;

// The value most of the Agents read hold, the first among equals; undefined when none was read.
function mostHeld(values:(string|null|undefined)[]):string|null|undefined {
 const counts=new Map<string|null,number>();
 for(const value of values) if(value!==undefined) counts.set(value,(counts.get(value)??0)+1);
 let best:string|null|undefined; let most=0;
 for(const [value,count] of counts) if(count>most) { best=value; most=count; }
 return best;
}

// The words of one section: `all` and `differKey` say what the Agents hold ({0} the value); `unread` names the Agents not
// read; `confirm` and `confirmOverKey` ask before writing over; `error` turns a route's code into the section's line.
// `differKey` and `confirmOverKey` name counted strings (#1415): the first takes its form from how many Agents were read,
// the second from how many it writes over.
export type ApplyWords={all:string,differKey:string,unread:string,confirm:string,confirmOverKey:string,error:(code:string)=>string,missing?:string};
// What the Agents hold now, the section's apply button, its lines and its confirmation. `id` names the section's parts
// (`<id>-held`, `<id>-apply`); `nameOf` draws a value in a line, `textOf` writes it in the dialog's heading. The picker
// goes between the status lines and the button (`children`), for an Administrator only; `blocked` holds the button while
// there is nothing to pick. A section that says once who may change it gives no `ownerOnly` line to each of its parts.
export function ApplyBar({apply,id,owner,blocked=false,words,nameOf,textOf,ownerOnly,children}:{apply:CompanyApply,id:string,owner:boolean,blocked?:boolean,words:ApplyWords,
 nameOf:(value:string|null)=>ReactNode,textOf:(value:string|null)=>string,ownerOnly:string,children?:ReactNode}) {
 const {t}=useI18n();
 // "Every agent" is said only of every Agent (#2610): while some were not read, the line speaks of the ones read, and the
 // unread line below names the others.
 const status=apply.common===undefined?null:apply.differ===0?apply.unread.length?t('settingsApplyAllRead','{0}'):words.all:t(...counted(words.differKey,apply.read,apply.differ,apply.read,'{0}'));
 const [before,after]=(status??'').split('{0}');
 return <>
  {status!==null&&<p className="set-hint" id={`${id}-held`} role="status">{before}{nameOf(apply.common??null)}{after}</p>}
  {apply.unread.length>0&&<p className="set-hint">{words.unread.replace('{0}',apply.unread.join(', '))}</p>}
  {owner&&<>
   {children}
   <div className="set-actions"><button type="button" className="btn btn--primary btn--sm" id={`${id}-apply`} disabled={apply.applying||blocked}
    onClick={apply.press}>{apply.applying?t('settingsApplying'):t('settingsApply')}</button></div>
  </>}
  {apply.error&&<p className="set-err" role="alert">{words.error(apply.error)}</p>}
  {apply.missing.length>0&&words.missing&&<p className="set-err" role="alert">{words.missing.replace('{0}',apply.missing.join(', '))}</p>}
  {apply.missed.length>0&&<p className="set-err" role="alert">{t('settingsApplyNotWritten',apply.missed.join(', '))}</p>}
  {!owner&&ownerOnly&&<p className="set-hint">{ownerOnly}</p>}
  {/* The archive's one confirmation (app/archive-confirm.tsx), naming each Agent the apply writes over with its face. */}
  {apply.confirming&&<ArchiveConfirm heading={words.confirm.replace('{0}',textOf(apply.value))} confirmLabel={t('settingsApply')}
   stops={apply.another.map(agent=>({about:agent.id,kind:'run',title:'',agent:agent.name,agent_id:agent.id}))} sentence={(_,name)=>name}
   lead={<>{apply.another.length>0&&<p>{t(...counted(words.confirmOverKey,apply.another.length))}</p>}{apply.unread.length>0&&<p>{t('settingsApplyConfirmUnread',apply.unread.join(', '))}</p>}</>}
   confirm={apply.apply} cancel={apply.cancel}/>}
 </>;
}
