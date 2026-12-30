'use client';
import { useEffect, useState } from 'react';
import { readOrder } from '@/lib/read-order';
import { useI18n } from '@/lib/i18n-client';
import { effortLabelKey, effortLevels, knownEffort } from '@/lib/engine-effort.mjs';

// What a Task alone may run on, for New task and the Task window alike (#2158, #4908): the Engine's own model options,
// grouped by provider and read when they are first wanted, and its thinking levels. A model's value in a select is
// `provider::model`, as the Engine keeps the two apart.
export type Provider={slug:string,label:string,models:string[]};

/** The Engine's model options: null until read, [] when it offered none. */
export function useModelOptions(company:string,wanted:boolean):Provider[]|null {
 const [providers,setProviders]=useState<Provider[]|null>(null); const [reads]=useState(readOrder);
 useEffect(()=>{
  if(!wanted||providers) return;
  return reads.ask(signal=>fetch(`/api/board/card/models?company=${encodeURIComponent(company)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as {providers?:Provider[]}:null),found=>setProviders(Array.isArray(found.providers)?found.providers:[]),{failed:()=>setProviders([])});
 },[wanted,providers,company,reads]);
 return providers;
}
/** A select's value as the pair it names; null for the Agent's own model. */
export function modelPicked(value:string):{provider:string,model:string}|null {
 if(!value) return null;
 const at=value.indexOf('::');
 return at<0?{provider:'',model:value}:{provider:value.slice(0,at),model:value.slice(at+2)};
}
export const ModelOptions=({providers}:{providers:Provider[]})=><>{providers.map(one=><optgroup key={one.slug} label={one.label}>
 {one.models.map(name=><option key={`${one.slug}::${name}`} value={`${one.slug}::${name}`}>{name}</option>)}
</optgroup>)}</>;

/** The Engine's thinking levels, the Agent's own first (`own`), and a level the Task holds that is none of them as it is. */
export function EffortOptions({own,held=''}:{own:string,held?:string}) {
 const {t}=useI18n();
 return <><option value="">{own}</option>{held&&!knownEffort(held)&&<option value={held}>{held}</option>}
  {effortLevels.map(level=><option key={level} value={level}>{t(effortLabelKey(level))}</option>)}</>;
}
