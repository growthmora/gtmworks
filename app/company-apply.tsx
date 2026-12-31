'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { counted } from '@/lib/i18n.mjs';
import { toast } from './toast';
import { holdSaved, savedAt, send, useSavedEach } from './settings-saved';

// A Company-wide setting is applied, not stored (spec #935; GLOSSARY: Fallback model, Default model): the default model
// (#938), the Fallback model (#937), what images are made with (#1131) and each side job's model (#1262). Each Agent's
// profile holds its own value, read from the Engine; the row says whether they all hold one, or how many hold another.
// A choice saves at once (#2705): it is applied to every Agent, the row shows a short "Saved" tick, and a toast offers
// Undo, which applies the value most of them held before. Nothing waits on a save bar. After the apply, each Agent that
// was not written is named, and choosing again tries it again; after a partly failed Undo, choosing its value again is
// the same Undo, on the Agents it left unwritten alone (#3218). The value shown is the one most Agents hold, the main
// Agent's first among equals (it is listed first).

// `entries` are each Agent's held value under its own key (null: its profile could not be read), `valueOf` the value a
// held entry stands for and `heldFor` the entry a written Agent then holds. `request` is the one request that applies a
// value to every Agent; its answer names each Agent's outcome. An Undo sends it `undo` (#3204): the Agents the apply wrote
// and the value it wrote them, so only those still holding it are written back. `initial` is the value shown when no Agent holds one yet,
// for a setting whose value has no None row (#1131).
type Outcome={agent?:unknown,name?:unknown,outcome?:unknown};
export type ApplyAgent={id:string,name:string};
// What an Undo sends with its value (#3204): the Agents its apply wrote and the value it wrote them.
export type ApplyUndo={agents:string[],holds:string|null};
// How long the "Saved" tick stays beside the row.
const savedFor=2500;
// A partly failed Undo (#3218), by the setting and Agents it applies to: its value and its scope narrowed to the Agents it
// left unwritten. Choosing that value again sends the same Undo, never an ordinary apply over an Agent it kept as changed
// or never targeted; any other choice drops it. Read only when a choice is made, so nothing is drawn from it.
const retries=new Map<string,{value:string|null,undoes:ApplyUndo}>();
export function useCompanyApply<T>({agents,entries,valueOf,heldFor,request,readAt,applied,initial=null,writable=()=>true}:{agents:ApplyAgent[],entries:{key:string,server:T|null}[],
 valueOf:(held:T)=>string|null,heldFor:(value:string|null)=>T,request:(value:string|null,undo?:ApplyUndo)=>Promise<Awaited<ReturnType<typeof send>>>,readAt:number,applied:string,initial?:string|null,
 writable?:(value:string|null)=>boolean}) {
 const {t}=useI18n();
 const held=useSavedEach<T|null>(entries,readAt);
 // undefined: the Agent's profile could not be read now.
 const values=held.map(one=>one===null?undefined:valueOf(one));
 const common=mostHeld(values);
 // The value being applied, or one left unwritten on some Agent, which choosing again retries.
 const [picked,setPicked]=useState<string|null|undefined>(undefined);
 const value=picked===undefined?(common??initial):picked;
 const [applying,setApplying]=useState(false); const [saved,setSaved]=useState(false);
 const [error,setError]=useState(''); const [missed,setMissed]=useState<string[]>([]); const [missing,setMissing]=useState<string[]>([]);
 // The setting for these Agents, as every control that applies it names it (the Providers status action and the Fallback
 // row apply the same one): a partly failed Undo started from one is retried from either.
 const scope=entries.map(entry=>entry.key).join('|');
 const tick=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{ if(tick.current) clearTimeout(tick.current); },[]);
 const holdingOther=(of:string|null|undefined)=>agents.filter((_,index)=>values[index]!==undefined&&values[index]!==of);
 const unread=agents.filter((_,index)=>values[index]===undefined).map(agent=>agent.name);
 const differ=holdingOther(common).length;
 // `restore` is the value an Undo of this apply would bring back; `undoes` says this apply is such an Undo, and of what.
 const apply=async(sent:string|null,{restore,undoes:asked}:{restore?:string|null|undefined,undoes?:ApplyUndo}={}):Promise<boolean>=>{
  const retry=retries.get(scope);
  const undoes=asked??(retry&&retry.value===sent?retry.undoes:undefined);
  // Any other choice drops the Undo at once, whether or not its own apply then succeeds.
  if(!undoes) retries.delete(scope);
  setApplying(true); setPicked(sent); setSaved(false); setError(''); setMissed([]); setMissing([]);
  const answer=await request(sent,undoes);
  setApplying(false);
  // An Undo that failed as a whole is tried again, when the restore value is chosen again, under the same Agents (#3218).
  if(!answer.ok) { setPicked(undefined); setError(answer.error||'failed'); if(undoes) retries.set(scope,{value:sent,undoes}); return false; }
  const outcomes=Array.isArray(answer.data?.agents)?answer.data.agents as Outcome[]:[];
  const at=savedAt(answer);
  for(const row of outcomes) {
   const index=agents.findIndex(agent=>agent.id===row.agent);
   if((row.outcome==='written'||row.outcome==='unchanged')&&index>=0) holdSaved(entries[index].key,heldFor(sent),at);
  }
  // An Agent the Engine says cannot use the value now is its own line: it was not written, and choosing again before its
  // key or sign-in is there would fail the same way.
  const missing=outcomes.filter(row=>row.outcome==='missing').map(row=>String(row.name||'')).filter(Boolean);
  const left=outcomes.filter(row=>!['written','unchanged','missing','changed'].includes(String(row.outcome))).map(row=>String(row.name||'')).filter(Boolean);
  // An Agent changed alone since the apply an Undo undoes keeps its value (#3204): named in the Undo's toast, never retried.
  const changed=outcomes.filter(row=>row.outcome==='changed').map(row=>String(row.name||'')).filter(Boolean);
  setMissing(missing); setMissed(left); setPicked(left.length||missing.length?sent:undefined);
  const unwritten=outcomes.filter(row=>typeof row.agent==='string'&&!['written','unchanged','changed'].includes(String(row.outcome))).map(row=>String(row.agent));
  if(undoes&&unwritten.length) retries.set(scope,{value:sent,undoes:{agents:unwritten,holds:undoes.holds}}); else retries.delete(scope);
  if(left.length||missing.length) return false;
  setSaved(true);
  if(tick.current) clearTimeout(tick.current);
  tick.current=setTimeout(()=>setSaved(false),savedFor);
  if(undoes) { toast(changed.length?t('settingsUndoneKept',changed.join(', ')):t('settingsUndone')); return true; }
  // Undo applies the one value they all held before (`restorable`), to the Agents this apply wrote alone; an Undo itself
  // offers none.
  const wrote=outcomes.filter(row=>row.outcome==='written'&&typeof row.agent==='string').map(row=>String(row.agent));
  toast(applied,restore!==undefined&&restore!==sent&&wrote.length?{action:{label:t('settingsUndo'),undoes:true,run:()=>{ void apply(restore,{undoes:{agents:wrote,holds:sent}}); }}}:{});
  return true;
 };
 // A choice saves at once; the value every read Agent already holds changes nothing.
 // What an Undo can bring back exactly: the one value every Agent held, all of them read, and one this setting's route takes
 // (`writable`: a default model or an image backend is never set back to none, a Fallback model takes one model or none).
 // Agents that held different values are not offered an Undo that would write the most held one over the others.
 const restorable=differ===0&&!unread.length&&common!==undefined&&writable(common)?common:undefined;
 const pick=(next:string|null)=>{ if(applying||(next===common&&!differ&&!missed.length&&!missing.length&&picked===undefined)) return; void apply(next,{restore:restorable}); };
 // The shown value is not on every Agent. A select fires no change when its shown value is chosen again, so a row that
 // cannot be pressed again offers it by name (ApplyAgain).
 const uneven=!applying&&(differ>0||missed.length>0||missing.length>0);
 return {value,values,pick,choose:apply,common,restorable,differ,uneven,read:agents.length-unread.length,unread,applying,saved,error,missed,missing};
}
export type CompanyApply=ReturnType<typeof useCompanyApply>;

/** The shown value applied to every Agent, while some hold another or did not take it. */
export function ApplyAgain({apply}:{apply:CompanyApply}) {
 const {t}=useI18n();
 return apply.uneven&&apply.value!==null?<p className="set-hint"><button type="button" className="link-btn" onClick={()=>apply.pick(apply.value)}>{t('settingsApplyEveryAgent')}</button></p>:null;
}

// The value most of the Agents read hold, the first among equals; undefined when none was read.
function mostHeld(values:(string|null|undefined)[]):string|null|undefined {
 const counts=new Map<string|null,number>();
 for(const value of values) if(value!==undefined) counts.set(value,(counts.get(value)??0)+1);
 let best:string|null|undefined; let most=0;
 for(const [value,count] of counts) if(count>most) { best=value; most=count; }
 return best;
}

// The words of one setting: `differKey` says how many Agents hold another value ({0} the one most hold); `unread` names the Agents not
// read; `error` turns a route's code into the row's line. `differKey` names a counted string (#1415), its form taken from
// how many Agents were read.
export type ApplyWords={differKey:string,unread:string,error:(code:string)=>string,missing?:string};
// What the Agents hold now and what the last choice left undone, under the row's choices. `id` names the line
// (`<id>-held`); `nameOf` draws a value in it. A setting that says once who may change it gives no `ownerOnly` line.
export function AppliedLines({apply,id,owner,words,nameOf,ownerOnly}:{apply:CompanyApply,id:string,owner:boolean,words:ApplyWords,nameOf:(value:string|null)=>ReactNode,ownerOnly:string}) {
 const {t}=useI18n();
 // "Every agent" is said only of every Agent (#2610): while some were not read, the line speaks of the ones read, and the
 // unread line below names the others.
 const status=apply.common===undefined||apply.differ===0&&!apply.unread.length?null:apply.differ===0?t('settingsApplyAllRead','{0}'):t(...counted(words.differKey,apply.read,apply.differ,apply.read,'{0}'));
 const [before,after]=(status??'').split('{0}');
 return <>
  {status!==null&&<p className="set-hint" id={`${id}-held`} role="status">{before}{nameOf(apply.common??null)}{after}</p>}
  {apply.unread.length>0&&<p className="set-hint">{words.unread.replace('{0}',apply.unread.join(', '))}</p>}
  {apply.error&&<p className="set-err" role="alert">{words.error(apply.error)}</p>}
  {apply.missing.length>0&&words.missing&&<p className="set-err" role="alert">{words.missing.replace('{0}',apply.missing.join(', '))}</p>}
  {apply.missed.length>0&&<p className="set-err" role="alert">{t('settingsApplyNotWritten',apply.missed.join(', '))}</p>}
  {!owner&&ownerOnly&&<p className="set-hint">{ownerOnly}</p>}
 </>;
}
