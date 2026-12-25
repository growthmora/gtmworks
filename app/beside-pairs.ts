'use client';
import { useMemo, useSyncExternalStore } from 'react';
import type { BoxEntry } from '@/lib/command-search.mjs';
import { dropPair, mostPairs, nothingKept, savePair, type Pair } from '@/lib/beside.mjs';
import { useI18n } from '@/lib/i18n-client';
import { nameOf } from './beside-carry';
import { besideKept, openPage, openPair, pairNow } from './beside-store';
import { useBeside, useNameOf } from './beside';
import { useNarrow } from './frame';
import { toast } from './toast';

const idOf=(pair:Pair)=>`pair:${pair.left} ${pair.right}`; const saveId='action:pair-save';

/** The pairs of pages kept (#5172) as the search box offers them, by their two pages' names, after "Save this pair" while two are open: a
 * phone has neither. `take`: does what the one chosen says. */
export function usePairs({person,company}:{person:string,company:string}) {
 const {t}=useI18n(); const narrow=useNarrow(); const store=besideKept(person,company); const {pairs,share}=useSyncExternalStore(store.subscribe,store.get,()=>nothingKept);
 const two=useBeside(); const now=two.guest&&!narrow?pairNow():null; const saves=!!now;
 const nameFor=useNameOf(); const names=(pair:Pair)=>t('besidePairNames',nameFor(pair.left).title,nameFor(pair.right).title);
 const listed=narrow?'':pairs.map(pair=>`${idOf(pair)}\n${names(pair)}`).join('\n'); const save=t('besidePairSave');
 const entries=useMemo(():BoxEntry[]=>{
  const lines=listed?listed.split('\n'):[];
  return [...saves?[{group:'actions',id:saveId,name:save,href:'',icon:'beside'} as BoxEntry]:[],...lines.flatMap((id,at)=>at%2?[]:[{group:'pairs',id,name:lines[at+1],href:'',icon:'beside'} as BoxEntry])];
 },[listed,saves,save]);
 const has=(id:string)=>id===saveId||id.startsWith('pair:');
 const gone=(key:string)=>nameOf(key)?.gone;
 const take=(id:string)=>{
  if(id===saveId) {
   const kept=now&&savePair(pairs,{...now,share:share??0.5});
   if(kept) store.set({pairs:kept}); toast(kept?t('besidePairSaved'):t('besidePairFull',mostPairs),{icon:kept?'check':'x'}); return;
  }
  const pair=pairs.find(one=>idOf(one)===id); if(!pair) return;
  const left=[pair.left,pair.right].filter(key=>!gone(key));
  if(left.length===2) { if(openPair(pair)) store.set({share:pair.share}); else toast(t('besidePairNoRoom',nameFor(pair.left).title),{icon:'beside'}); return; }
  if(left.length) openPage(`/c/${location.pathname.split('/')[2]}/${left[0]}`);
  toast(t(left.length?'besidePairHalf':'besidePairGone'),{icon:'beside'});
 };
 const remove=(id:string)=>{ const pair=pairs.find(one=>idOf(one)===id); if(pair) { store.set({pairs:dropPair(pairs,pair)}); toast(t('besidePairRemoved')); } };
 return {entries,has,take,remove};
}
