'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { noChange } from '@/lib/hydrated';
import { cleanContent } from '@/lib/studio/posts.mjs';

// The Company's posts in the browser (lab): one store every part of the page reads, so a post dragged in the calendar has
// moved in the feed and in the editor in the same frame. A change shows at once and is sent after; what the server says
// replaces it. Words are sent a moment after the last key, over the revision they were written on: when someone else
// changed the post meanwhile, nothing is overwritten and the editor asks whose words to keep.
export type Post=import('@/lib/studio/posts.mjs').Post;
export type Content=import('@/lib/studio/posts.mjs').Content;
type Mine={content:Content,at:string|null};
// `ghost`: a post the month's plan only proposes (app/studio/plan-bar.tsx); the store never holds one.
export type Held=Post&{ghost?:boolean,fresh?:boolean,saving?:boolean,unsaved?:boolean,conflict?:Post|null,problem?:string|null};
type Row={server:Post|null,mine:Mine|null,sending:boolean,again:boolean,conflict:Post|null,problem:string|null,timer?:ReturnType<typeof setTimeout>};
type Store={company:string,rows:Map<string,Row>,stamp:string|null,list:Held[],listeners:Set<()=>void>,reading:Promise<void>|null,failed:boolean,read:boolean};

// Kept between the Studio's pages in the browser alone: the server draws each page from that request's own read.
const stores=new Map<string,Store>();
type Read={stamp:string,posts:Post[]|null};
function storeOf(company:string,first?:Read|null):Store {
 let store=stores.get(company);
 if(!store) { store={company,rows:new Map(),stamp:null,list:[],listeners:new Set(),reading:null,failed:false,read:false}; if(typeof window!=='undefined') stores.set(company,store); }
 // What the server drew the page with is the store's first read, taken before the first paint.
 if(first?.posts&&!store.read) { take(store,first.posts); store.stamp=first.stamp; store.read=true; store.list=[...store.rows].map(([id,row])=>shown(id,row)); }
 return store;
}
export const blank=(id:string,mine:Mine):Post=>({id,content:mine.content,status:'idea',at:mine.at,revision:0,person:null,agent:null,decidedBy:null,decidedAt:null,note:null,publishedAt:null,url:null,numbers:{},created:new Date().toISOString(),updated:new Date().toISOString(),archived:null});
function shown(id:string,row:Row):Held {
 const base=row.server??blank(id,row.mine!);
 return {...base,...(row.mine??{}),fresh:!row.server,saving:row.sending,unsaved:!!row.mine,conflict:row.conflict,problem:row.problem};
}
function tell(store:Store) { store.list=[...store.rows].map(([id,row])=>shown(id,row)); for(const listener of store.listeners) listener(); }
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

function take(store:Store,posts:Post[]) {
 const kept=new Set<string>();
 for(const post of posts) {
  kept.add(post.id);
  const row=store.rows.get(post.id);
  // A read that set out before the last write landed is older than what is shown.
  if(row?.server&&row.server.revision>post.revision) continue;
  const next={...post,content:cleanContent(post.content)};
  if(row) row.server=row.server&&row.server.revision===next.revision&&row.server.updated===next.updated?row.server:next;
  else store.rows.set(post.id,{server:next,mine:null,sending:false,again:false,conflict:null,problem:null});
 }
 for(const [id,row] of store.rows) if(!kept.has(id)&&row.server&&!row.mine&&!row.sending) store.rows.delete(id);
}
export function rereadPosts(company:string):Promise<void> {
 const store=storeOf(company);
 return store.reading??=(async()=>{
  try {
   const answer=await fetch(`/api/studio/posts?company=${company}${store.stamp?`&since=${encodeURIComponent(store.stamp)}`:''}`);
   if(!answer.ok) throw new Error('refused');
   const body=await answer.json() as {stamp:string,posts:Post[]|null};
   store.stamp=body.stamp; if(body.posts) take(store,body.posts); store.failed=false; store.read=true;
  } catch { store.failed=true; }
  finally { store.reading=null; tell(store); }
 })();
}

type Answer={post?:Post,error?:string,task?:string|null};
async function send(company:string,body:object):Promise<Answer> {
 try { const answer=await fetch('/api/studio/posts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...body})}); return await answer.json() as Answer; }
 catch { return {error:'unavailable'}; }
}
async function save(store:Store,id:string) {
 const row=store.rows.get(id); if(!row?.mine||row.conflict) return;
 if(row.sending) { row.again=true; return; }
 clearTimeout(row.timer); row.sending=true; row.again=false; row.problem=null;
 const sent=row.mine, based=row.server; tell(store);
 const {post,error}=await send(store.company,{act:'save',post:id,content:sent.content,at:sent.at,expected:based?.revision??0});
 row.sending=false;
 // What was typed stays as it was typed (a space at the end, a line begun) while the kept words are the same ones.
 if(post) { const kept=cleanContent(post.content); row.server={...post,content:same(cleanContent(sent.content),kept)?sent.content:kept}; if(row.mine&&same(row.mine,sent)) row.mine=null; else row.again=true; }
 else if(error==='changed') {
  await rereadPosts(store.company);
  const now=store.rows.get(id)?.server;
  // Only its standing moved (sent, approved): the words written here go over it. Its words moved too: the person is asked.
  if(now&&based&&same(now.content,based.content)&&now.at===based.at) row.again=true; else row.conflict=now??null;
 } else row.problem=error??'unavailable';
 tell(store);
 if(row.again&&!row.conflict) await save(store,id);
}
/** A post's words or day changed here: shown at once, sent after `wait` milliseconds with no further change. */
export function changePost(company:string,id:string,change:Partial<Mine>|((was:Mine)=>Partial<Mine>),wait=700) {
 const store=storeOf(company), row=store.rows.get(id); if(!row) return;
 const was=row.mine??{content:row.server!.content,at:row.server!.at};
 row.mine={...was,...(typeof change==='function'?change(was):change)};
 if(row.server&&same(row.mine,{content:row.server.content,at:row.server.at})&&!row.sending) row.mine=null;
 clearTimeout(row.timer); tell(store);
 if(row.mine) row.timer=setTimeout(()=>void save(store,id),wait);
}
/** A new post, on the page at once; it is kept with its first save, unless `quiet` leaves that to the first change. */
export function newPost(company:string,content:Partial<Content>,at:string|null,quiet=false):string {
 const store=storeOf(company), id=crypto.randomUUID();
 store.rows.set(id,{server:null,mine:{content:cleanContent(content),at},sending:false,again:false,conflict:null,problem:null});
 tell(store);
 if(!quiet) void save(store,id);
 return id;
}
/** A post made here and left with nothing in it is no post. */
export function dropBlank(company:string,id:string) {
 const store=storeOf(company), row=store.rows.get(id);
 if(!row||row.server||!row.mine) return;
 const {title,caption,slides,brief}=row.mine.content;
 if(title||caption.trim()||slides.length||brief.trim()) { void save(store,id); return; }
 clearTimeout(row.timer); store.rows.delete(id); tell(store);
}
/** Everything written on a post sent now, before an act on it; false when it could not be. */
export async function settlePost(company:string,id:string):Promise<boolean> {
 const store=storeOf(company), row=store.rows.get(id); if(!row) return false;
 if(row.mine) await save(store,id);
 for(let turn=0;turn<100&&row.sending;turn++) await new Promise(done=>setTimeout(done,50));
 return !row.mine&&!row.conflict&&!row.problem;
}
/** An act on a post (send, approve, changes, publish …); null when it is done, or what refused it. */
export async function actOnPost(company:string,id:string,act:string,{handed,...more}:{note?:string,url?:string,numbers?:Record<string,number>,handed?:(agent:string)=>void}={}):Promise<string|null> {
 const store=storeOf(company);
 if(!await settlePost(company,id)) return store.rows.get(id)?.problem??'changed';
 const row=store.rows.get(id)!;
 const {post,error,task}=await send(company,{act,post:id,expected:row.server?.revision,...more});
 if(post) { row.server={...post,content:cleanContent(post.content)}; tell(store); if(task) handed?.(task); return null; }
 await rereadPosts(company);
 return error??'unavailable';
}
/** Every post of the Company as it stands now, for a reader outside the Studio's pages (the search box). */
export async function readPosts(company:string):Promise<Held[]> { await rereadPosts(company); return storeOf(company).list; }
/** The conflict on a post settled: the person's own words over the newer ones, or the newer ones. */
export function settleConflict(company:string,id:string,keep:'mine'|'theirs') {
 const store=storeOf(company), row=store.rows.get(id); if(!row) return;
 row.conflict=null; if(keep==='theirs') row.mine=null;
 tell(store); if(row.mine) void save(store,id);
}

/** Every post of the Company, read again every 15 seconds while the tab is in sight and each time it comes back to it. */
export function usePosts(company:string,first?:Read|null) {
 const store=useMemo(()=>storeOf(company,first),[company,first]);
 const list=useSyncExternalStore(listener=>{ store.listeners.add(listener); return ()=>{ store.listeners.delete(listener); }; },()=>store.list,()=>store.list);
 useEffect(()=>{
  const read=()=>{ if(document.visibilityState==='visible') void rereadPosts(company); };
  if(!store.read||store.stamp!==first?.stamp) read();
  const every=setInterval(read,15000); document.addEventListener('visibilitychange',read); window.addEventListener('focus',read);
  return ()=>{ clearInterval(every); document.removeEventListener('visibilitychange',read); window.removeEventListener('focus',read); };
 },[company,store,first]);
 // Words not sent yet hold the tab for a moment, as any page with unsaved work does.
 useEffect(()=>{ const ask=(event:BeforeUnloadEvent)=>{ if([...store.rows.values()].some(row=>row.mine&&row.server)) event.preventDefault(); }; window.addEventListener('beforeunload',ask); return ()=>window.removeEventListener('beforeunload',ask); },[store]);
 return {posts:list,read:store.read,failed:store.failed};
}

/** The zone days and times are shown in: the Company's own, else the browser's; UTC until the page is alive. */
export const useZone=(own:string)=>useSyncExternalStore(noChange,()=>own||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',()=>own||'UTC');
/** A picture or a video sent to the Company's store: its name, or what refused it. */
export async function sendMedia(company:string,file:Blob):Promise<{name?:string,error?:string}> {
 try { const answer=await fetch(`/api/studio/media?company=${company}`,{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream'},body:file}); return await answer.json(); } catch { return {error:'unavailable'}; }
}
