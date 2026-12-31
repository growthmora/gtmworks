'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { send } from './settings-saved';
import { partUrl, useSettingsPart } from './settings-part-read';
import { goodInShape } from '@/lib/settings-part-good.mjs';
import { toast } from './toast';
import { groupToolKeys, toolKeyNames, type ToolKeyGroup } from '@/lib/tool-key-groups.mjs';
import { focusBack, whileSaving } from './while-saving';
import { RowOpener, useOpenRow } from './row-opener';
import { VideosMadeWith, WebSearchUses } from './settings-tool-backends';
import { TryAgain } from './try-again';

// Settings → Tools' keys (#1132, spec #1126): the keys the Engine's tools can use, as the Engine lists them for the
// Company (lib/tool-keys.mjs): each key's name, what it is for, the tools that use it and where to get it, in the
// Engine's own words, which stay in English as the Engine writes them, so a key is found by the name its documentation
// uses. gtmworks holds no list of their names. An Administrator enters, replaces or removes one; its value is never
// drawn back, and each change reaches every Agent of the Company. Whether a tool can run now is not drawn: the Engine
// has no answer for it (docs/engine-probes/tool-keys.md).
// The keys are grouped by what the Agents can do with them (#2518), from the tools the Engine says each one is used by
// (lib/tool-key-groups.mjs): each group says how many of its keys are set. A row reads as its maker's name, whether it is
// set, and the button (#4465); opened, it says what the key is for in the Engine's words (a keyless tier included, as the
// Engine writes it), its variable, the tools that use it, where to get it and Remove. Giving a key opens the row too, so
// what it is for and where to get it are read beside the field.
type Named={agent:string|null,name:string|null};
type ToolKey={name:string,description:string,url:string|null,tools:string[],set:boolean,waiting:Named[],leftover:Named[]};
export type ToolKeysData={keys:ToolKey[]|null,unknown:Named[]|null};
const good=(data:ToolKeysData)=>goodInShape('toolKeys',data);
// A failure the Engine may have applied part of (or a lost answer) is not said to be refused: the list is read again.
const groupTitles:Record<ToolKeyGroup,string>={web:'toolKeysGroupWeb',browser:'toolKeysGroupBrowser',media:'toolKeysGroupMedia',voice:'toolKeysGroupVoice',memory:'toolKeysGroupMemory',other:'toolKeysGroupOther'};
const reasons:Record<string,string>={toolKeyInvalid:'toolKeysInvalid',toolKeyNotAllowed:'toolKeysOwnerOnly',toolKeyNoSpace:'toolKeysNoEngine',toolKeyUnknown:'toolKeysInvalid',toolKeyFailed:'toolKeysUnconfirmed'};

export function ToolKeys({company,asked}:{company:string,asked:number}) {
 const {t}=useI18n();
 const [again,setAgain]=useState(0);
 const read=useSettingsPart<ToolKeysData>(partUrl(company,'toolKeys'),asked+again,good);
 const names=(list:Named[])=>list.map(one=>one.name||t('settingsModelsAnAgent')).join(', ');
 const keys=read.data?.keys;
 const groups=keys?groupToolKeys(keys):[]; const makers=toolKeyNames(keys??[]);
 // What every Agent searches with (#3707) is the Engine's own choice, which a keyless backend serves with no key at all:
 // once the keys are read with no web key among them, it is a Web search group of its own.
 const ownWeb=!groups.some(found=>found.group==='web');
 // And what every Agent makes videos with (#3707), a Media group of its own once the keys are read with no media key.
 const ownMedia=!groups.some(found=>found.group==='media');
 let body;
 if(!keys&&read.state==='reading') body=<div className="panel-card"><p className="panel-empty">{t('settingsPartReading')}</p></div>;
 else if(!keys) body=<div className="panel-card"><p className="panel-empty" id="tk-unread"><span>{t('toolKeysUnread')}</span> <TryAgain again={read.again} asking={read.asking}/></p></div>;
 else if(!keys.length) body=<div className="panel-card"><p className="panel-empty" id="tk-none">{t('toolKeysNone')}</p></div>;
 else body=<div className="tk-groups" id="tk-list">{groups.map(({group,keys:held,set})=><section key={group} className="set-group" id={`tk-group-${group}`} aria-labelledby={`tk-group-${group}-h`}>
  <div className="set-group__row"><h4 className="set-group__h" id={`tk-group-${group}-h`}>{t(groupTitles[group])}</h4>
   <span className="set-hint" id={`tk-group-${group}-set`}>{t('toolKeysGroupSet',String(set),String(held.length))}</span></div>
  {/* What every Agent searches with (#3707): the backends the keys of this group make ready. */}
  {group==='web'&&<WebSearchUses company={company} asked={asked+again}/>}
  {/* What every Agent makes videos with (#3707): the backends the keys of this group make ready. */}
  {group==='media'&&<VideosMadeWith company={company} asked={asked+again}/>}
  <ul className="panel-card">{held.map(key=><ToolKeyRow key={key.name} company={company} row={key} maker={makers[key.name]} names={names} changed={()=>setAgain(value=>value+1)}/>)}</ul>
 </section>)}</div>;
 const unknown=read.data?.unknown;
 return <section className="dp-sec" aria-labelledby="sov-h">
  {keys&&ownWeb&&<section className="set-group" id="tk-group-web" aria-labelledby="tk-group-web-h">
   <div className="set-group__row"><h4 className="set-group__h" id="tk-group-web-h">{t('toolKeysGroupWeb')}</h4></div>
   <WebSearchUses company={company} asked={asked+again}/>
  </section>}
  {keys&&ownMedia&&<section className="set-group" id="tk-group-media" aria-labelledby="tk-group-media-h">
   <div className="set-group__row"><h4 className="set-group__h" id="tk-group-media-h">{t('toolKeysGroupMedia')}</h4></div>
   <VideosMadeWith company={company} asked={asked+again}/>
  </section>}
  {body}
  {read.state==='failed'&&keys&&<p className="set-hint" role="status"><span>{t('settingsPartReadAgain')}</span> <TryAgain again={read.again} asking={read.asking}/></p>}
  {unknown&&unknown.length>0&&<p className="set-hint" id="tk-unknown">{t('toolKeysUnknown',names(unknown))}</p>}
 </section>;
}

// One key: its maker's name and whether the Company holds it, with Give or Replace beside them; the rest once the row is
// opened; and the one field that gives it, which starts empty every time and is cleared as it is sent. A key the Company
// lacks says so by its button and its group's count alone. What a key left behind, or has not reached, stays in sight, with
// the Remove it asks for.
function ToolKeyRow({company,row,maker,names,changed}:{company:string,row:ToolKey,maker:string,names:(list:Named[])=>string,changed:()=>void}) {
 const {t}=useI18n();
 const [open,setOpen]=useState(false); const {open:shown,toggle,show,body}=useOpenRow<HTMLDivElement>(); const [value,setValue]=useState(''); const [busy,setBusy]=useState(false);
 const [error,setError]=useState(''); const [missed,setMissed]=useState<Named[]>([]);
 const id=`tk-${row.name.toLowerCase().replace(/_/g,'-')}`;
 const act=async(intent:'set'|'remove')=>{
  if(busy) return;
  if(intent==='set'&&value.trim().length<8) { setError('toolKeyInvalid'); return; }
  const sent=value.trim(); setValue('');
  setBusy(true); setError(''); setMissed([]);
  const answer=await send('/api/tool-keys',{company,name:row.name,intent,...(intent==='set'?{value:sent}:{})});
  setBusy(false);
  // A change the Engine may have taken is read again, so the row shows what the Engine holds whatever the answer.
  if(!answer.ok) { setError(answer.error||'toolKeyFailed'); changed(); return; }
  setOpen(false);
  const agents=Array.isArray(answer.data?.agents)?answer.data.agents as (Named&{done:boolean})[]:[];
  const left=agents.filter(one=>!one.done);
  setMissed(left);
  if(!left.length) toast(t(intent==='set'?'settingsModelsKeySaved':'settingsModelsKeyRemoved'));
  // The form closed (or the key removed takes Remove away): the focus goes to the row's Give or Replace (#3518).
  focusBack(document.getElementById(`${id}-open`),document.getElementById(`${id}-form`),document.getElementById(`${id}-remove`));
  changed();
 };
 const left=row.leftover.length>0;
 const remove=(row.set||left)&&<button type="button" className="btn btn--secondary btn--sm" id={`${id}-remove`} {...whileSaving(busy)} aria-label={t('settingsModelsKeyRemoveLabel',maker)} onClick={()=>act('remove')}>{t('settingsModelsKeyRemove')}</button>;
 return <li className="panel-row tk-row" id={id}>
  <div className="panel-row__text">
   <RowOpener id={`${id}-name`} title={<bdi dir="ltr" lang="en">{maker}</bdi>} line={row.set?<span id={`${id}-state`}>{t('settingsModelsKeySet')}</span>:undefined} open={shown} onOpen={toggle} controls={`${id}-body`}/>
   {row.waiting.length>0&&<span className="panel-row__d" id={`${id}-waiting`}>{t('toolKeysWaiting',names(row.waiting))}</span>}
   {left&&<span className="panel-row__d" id={`${id}-leftover`}>{t('toolKeysLeftover',names(row.leftover))}</span>}
  </div>
  {left&&remove}
  <button type="button" className="link-btn" id={`${id}-open`} aria-expanded={open} aria-controls={`${id}-form`} aria-label={`${t(row.set?'settingsModelsKeyReplace':'settingsModelsKeyGive')} · ${maker}`}
   onClick={()=>{ if(!open) show(); setOpen(!open); setValue(''); setError(''); }}>{t(row.set?'settingsModelsKeyReplace':'settingsModelsKeyGive')}</button>
  <div className="row-body" id={`${id}-body`} ref={body} hidden={!shown}>
   {row.description&&<span className="panel-row__d" dir="ltr" lang="en">{row.description}</span>}
   <span className="panel-row__d"><bdi dir="ltr"><code className="tk-name">{row.name}</code></bdi></span>
   {row.tools.length>0&&<span className="panel-row__d">{t('toolKeysTools')} <bdi dir="ltr">{row.tools.join(', ')}</bdi></span>}
   {(row.url||(!left&&remove))&&<span className="row-body__acts">{row.url&&<a className="link-btn" href={row.url} target="_blank" rel="noopener noreferrer" id={`${id}-get`}>{t('toolKeysGet')}</a>}{!left&&remove}</span>}
  </div>
  {open&&<div className="sub-step" id={`${id}-form`}>
   <label className="set-label" htmlFor={`${id}-value`}>{t('settingsModelsKeyValue')}</label>
   <input className="set-input" id={`${id}-value`} type="password" dir="ltr" autoComplete="new-password" spellCheck={false} value={value} readOnly={busy}
    onChange={event=>setValue(event.target.value)} onKeyDown={event=>{ if(event.key==='Enter') act('set'); }}/>
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--primary btn--sm" id={`${id}-save`} {...whileSaving(busy)} onClick={()=>act('set')}>{t('settingsModelsKeySave')}</button></div>
  </div>}
  {busy&&<p className="set-hint is-saving" role="status">{t('settingsSaving')}</p>}
  {error&&<p className="set-err" role="alert">{t(reasons[error]??'toolKeysUnconfirmed')}</p>}
  {missed.length>0&&<p className="set-err" role="alert">{t('settingsSpeechNotReached',names(missed))}</p>}
 </li>;
}
