'use client';
import { useCallback, useSyncExternalStore } from 'react';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import type { BoardDefaults } from '@/lib/engine/board.mjs';

// What this browser keeps for a Company's Kanban page beside the board it chose (app/board-read.ts, #4908): the boards
// pinned as tabs in their order, the columns that are collapsed and whether Running is grouped by Agent. It is one
// person's way of looking at the board, so it stays in their browser as the chosen board does, and no table holds it.
// Beside it, in this page's memory only, the boards as the switcher last read them, for the parts that draw from them.

/** A board as the switcher reads it. Its default work folder comes only to a person who may write. */
export type BoardInfo={slug:string,name:string,total:number,running?:number,description?:string,icon?:string,folder?:string,project?:{id:string,name:string}|null};
export type BoardList={boards:BoardInfo[],defaults?:BoardDefaults,projects?:{id:string,name:string}[]};

type Kept<T>={read:(company:string)=>T,write:(company:string,value:T)=>void,listen:(listener:()=>void)=>()=>void,first:T};
/** One value for each Company, in this browser's storage; `valid` reads what is stored, and storage refused is only this visit's. */
function keptIn<T>(name:string,first:T,valid:(stored:unknown)=>T):Kept<T> {
 const values=new Map<string,T>(); const listeners=new Set<()=>void>();
 const key=(company:string)=>`gtmworks.kanban.${name}.${company}`;
 return {first,
  read(company) {
   if(!values.has(company)) { let stored:unknown=null; try { stored=JSON.parse(localStorage.getItem(key(company))??'null'); } catch { /* refused, or not ours */ } values.set(company,valid(stored)); }
   return values.get(company) as T;
  },
  write(company,value) { values.set(company,value); try { localStorage.setItem(key(company),JSON.stringify(value)); } catch { /* storage is the browser's to refuse */ } listeners.forEach(listener=>listener()); },
  listen(listener) { listeners.add(listener); return ()=>{ listeners.delete(listener); }; }};
}
const words=(stored:unknown)=>Array.isArray(stored)?[...new Set(stored.filter((one):one is string=>typeof one==='string'))]:[];

export const pinnedBoards=keptIn<string[]>('pins',[],stored=>words(stored).filter(slug=>boardSlugOf(slug)));
export const collapsedColumns=keptIn<string[]>('collapsed',[],words);
/** null until the person chooses, when the Engine's own default stands. */
export const lanesChoice=keptIn<boolean|null>('lanes',null,stored=>typeof stored==='boolean'?stored:null);
/** Whether a Task's words are formatted where the Engine's own default shows them plain; null until the person chooses. */
export const markdownChoice=keptIn<boolean|null>('markdown',null,stored=>typeof stored==='boolean'?stored:null);

/** A kept value as a part sees it change; the first value on the server and until the page has its script. */
export function useKept<T>(kept:Kept<T>,company:string):T {
 return useSyncExternalStore(kept.listen,()=>kept.read(company),()=>kept.first);
}

const lists=new Map<string,BoardList>(); const listListeners=new Set<()=>void>();
/** The switcher's read, for every part of the page that draws a board's name, folder or defaults. */
export function tellBoards(company:string,list:BoardList) { lists.set(company,list); listListeners.forEach(listener=>listener()); }
export function useBoards(company:string):BoardList|null {
 return useSyncExternalStore(useCallback((listener:()=>void)=>{ listListeners.add(listener); return ()=>{ listListeners.delete(listener); }; },[]),()=>lists.get(company)??null,()=>null);
}
