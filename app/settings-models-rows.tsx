'use client';
import { type KeyboardEvent, type ReactNode } from 'react';
import { useVisitState } from './visit-state';
import { useI18n } from '@/lib/i18n-client';
import { AppTile } from '@/components/app-tile';
import { markOf } from '@/lib/app-mark.mjs';
import { SettingsIcon } from './settings-icons';
import { useSettingsList } from './settings-list-bar';
import { byText } from '@/lib/settings-list.mjs';
import { whileSaving } from './while-saving';

// Settings › Providers' third part, "Models and settings" (#2705): each setting is a closed row showing its current value,
// which opens in place. A change saves at once: the row shows a short "Saved" tick beside its value and a toast offers
// Undo (app/company-apply.tsx); nothing waits on a save bar.

// One closed row: its name and its value, and its body below once opened. `saved` is the short tick after a save.
export function SettingRow({id,title,value,saved=false,children}:{id:string,title:string,value:ReactNode,saved?:boolean,children:ReactNode}) {
 const {t}=useI18n();
 // Open stays open where the section is drawn again and the row mounted anew (app/visit-state.ts); a save's redraw keeps
 // it in place (tests/drawn-without-reload.ts, #3160).
 const [open,setOpen]=useVisitState(`md-row:${id}`,false);
 return <div className="md-row" id={id}>
  <button type="button" className="panel-row md-row__head" id={`${id}-head`} aria-expanded={open} aria-controls={`${id}-body`} onClick={()=>setOpen(!open)}>
   <span className="panel-row__text"><span className="panel-row__t">{title}</span><span className="panel-row__d md-row__value" id={`${id}-value`}>{value}</span></span>
   {saved&&<span className="md-saved" id={`${id}-saved`} role="status"><SettingsIcon name="check"/><span>{t('settingsSavedTick')}</span></span>}
   <span className="panel-row__icon md-row__chev"><SettingsIcon name="down"/></span>
  </button>
  <div className="md-row__body" id={`${id}-body`} role="region" aria-labelledby={`${id}-head`} hidden={!open}>{children}</div>
 </div>;
}

// The arrow keys move through a list of choices as the reference's other radio groups do: down or right forward in
// English, down or left forward in Arabic; the first and last stop the arrow. Moving selects, as the effort control
// does (#179).
export function moveChoice(event:KeyboardEvent<HTMLElement>) {
 const key=event.key;
 if(key!=='ArrowLeft'&&key!=='ArrowRight'&&key!=='ArrowUp'&&key!=='ArrowDown') return null;
 event.preventDefault();
 return key==='ArrowDown'?1:key==='ArrowUp'?-1:key==='ArrowLeft'?-1:1;
}

export type Choice={provider:string,providerName:string,model:string};
// One account's group in a picker: the account's name in the person's words and its state in words, with its mark.
export type ChoiceGroup={name:string,state:string,dot:''|'part'|'off'};
const valueOf=(choice:Choice)=>`${choice.provider}/${choice.model}`;

// A model picker (#2705): a search box over the models the providers serve ("Search 37 models"), the models grouped by
// the account that serves them, each group showing the account's name and state, and each model by its plain name, never
// the Engine's provider/model id. `none` is a first row for no model (the Fallback's "None"); `extra` a value no account
// offers any more, drawn so the picker still shows what the Agents hold. `groupOf` names each provider's group, and
// `order` puts the groups in order (the Fallback's working accounts first). Each row's id is `<id>-<provider>-<model>`.
// The search is the shared bar of Settings' long lists (#3427, app/settings-list-bar.tsx): a model is found by its name,
// its provider's and its account's; the models of each account are in the order it serves them or by name; and, with
// more than one account, filtered to one account's.
export function ModelPicker({id,label,choices,extra,value,disabled,pick,none,groupOf,order}:{id:string,label:string,choices:Choice[],extra?:Choice|null,value:string|null,disabled:boolean,
 pick:(value:string|null)=>void,none?:{title:string,hint:string},groupOf:(provider:string,name:string)=>ChoiceGroup,order?:(providers:string[])=>string[]}) {
 const {t}=useI18n();
 const all=[...choices,...(extra?[extra]:[])];
 const accounts=[...new Map(all.map(choice=>[choice.provider,groupOf(choice.provider,choice.providerName).name])).entries()];
 // A model is found by its name, its provider's and the account name its group shows (a key the Owner renamed included).
 const {shown,narrowed,bar,none:nothing}=useSettingsList(all,{id:`${id}-find`,label:t('settingsModelsSearchLabel',label),placeholder:t(choices.length===1?'settingsModelsSearchOne':'settingsModelsSearch',String(choices.length)),
  text:choice=>`${choice.model} ${choice.providerName} ${groupOf(choice.provider,choice.providerName).name}`,
  sorts:[{key:'served',label:t('settingsModelsSortServed'),compare:null},{key:'name',label:t('settingsModelsSortName'),compare:byText(choice=>choice.model)}],
  filters:accounts.length>1?accounts.map(([provider,name])=>({key:provider,label:name,keep:(choice:Choice)=>choice.provider===provider})):[]});
 const providers=[...new Set(shown.map(choice=>choice.provider))];
 const groups=(order?order(providers):providers).map(provider=>({provider,rows:shown.filter(choice=>choice.provider===provider)}));
 // The rows in the order drawn, for the arrow keys: None first, then each group's.
 const rows:(Choice|null)[]=[...(none&&!narrowed?[null]:[]),...groups.flatMap(group=>group.rows)];
 const rowId=(choice:Choice|null)=>choice?`${id}-${choice.provider}-${choice.model}`:`${id}-none`;
 const chosen=rows.findIndex(choice=>(choice?valueOf(choice):null)===value);
 const move=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const step=moveChoice(event); if(step===null||disabled) return;
  // With nothing chosen yet, the arrow picks the row it is on.
  const next=chosen<0?index:Math.max(0,Math.min(rows.length-1,chosen+step));
  pick(rows[next]?valueOf(rows[next]!):null);
  document.getElementById(rowId(rows[next]))?.focus();
 };
 const row=(choice:Choice|null,group?:string)=>{
  const index=rows.indexOf(choice); const on=(choice?valueOf(choice):null)===value;
  return <button type="button" className="panel-row" role="radio" id={rowId(choice)} key={choice?valueOf(choice):'none'} aria-checked={on} aria-describedby={group}
   tabIndex={on||(chosen<0&&index===0)?0:-1} {...whileSaving(disabled)} onClick={()=>{ if(!disabled) pick(choice?valueOf(choice):null); }} onKeyDown={event=>move(event,index)}>
   <span className="panel-row__text"><span className="panel-row__t">{choice?<bdi dir="ltr">{choice.model}</bdi>:none?.title}</span>
    {!choice&&none&&<span className="panel-row__d">{none.hint}</span>}
    {choice&&choice===extra&&<span className="panel-row__d">{t('settingsFallbackOff')}</span>}</span>
   {on&&<span className="panel-row__meta" aria-hidden="true">✓</span>}
  </button>;
 };
 return <div className="md-pick">
  {bar}
  <div className="panel-card md-pick__list" id={`${id}-list`} role="radiogroup" aria-label={label} aria-busy={disabled||undefined}>
   {none&&!narrowed&&row(null)}
   {groups.map(group=>{ const first=group.rows[0]; const named=groupOf(group.provider,first.providerName); const head=`${id}-g-${group.provider}`;
    return <div className="md-group" key={group.provider}>
     <p className="md-group__head" id={head}><AppTile app={{key:group.provider,mark:markOf(named.name)}}/><span className="md-group__t"><bdi>{named.name}</bdi></span>
      <span className="md-group__s"><span className={`pv-dot${named.dot?` pv-dot--${named.dot}`:''}`} aria-hidden="true"/>{named.state}</span></p>
     {group.rows.map(choice=>row(choice,head))}
    </div>; })}
   {nothing}
  </div>
 </div>;
}
