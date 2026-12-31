'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from '@/lib/link';
import { boardGoes } from '@/lib/plan-board-open';
import { useI18n } from '@/lib/i18n-client';
import { markHolder } from './holder-mark';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { afterClosing, closeTabs, isNewChat, isTab, moveTab, newChatOf, openTab, reopenTab, tabAgent, tabBoard, tabConversation, type ChatTab } from '@/lib/chat-tabs.mjs';
import { askChatFocus, askComposerFocus } from '@/lib/composer-focus';
import { inDockFrame } from '@/lib/early-frame';
import { noChange } from '@/lib/hydrated';
import { pageBeingOpened, setPageBeingOpened, usePageBeingOpened } from '@/lib/page-opening';
import { standingOf, type Standing } from '@/lib/sidebar.mjs';
import type { SidebarChat } from '@/lib/sidebar-chats';
import { shownName, useAgentRenames } from './agent-renames';
import { besideKept, closeSide, takenBeside } from './beside-store';
import { nothingKept } from '@/lib/beside.mjs';
import { useBeside } from './beside';
import { pageNames, type PageName } from './beside-carry';
import { useBesideItem } from './beside-item';
import { useBoards } from './board-kept';
import { useOwnTab } from './own-tab';
import { chatTabs, keepTabsDrawn, nothingShown, takeTabKeys } from './chat-tabs-store';
import { useMac } from './command-search';
import { useAddressItems } from './conversation-address';
import { StandingMark } from './conversation-row';
import { useNarrow } from './frame';
import { MoreMenuItems, useMoreMenu, type MoreMenuItem } from './more-menu';
import { useShellPlace } from './shell-place';
import { useAddonOn } from './sidebar-addons';
import { askForOpenTabs, askForTabs, useAgentStates, useSidebarBoards, useSidebarChats, useSidebarOpenTabs, useSidebarRefresh, useSidebarTabs, useSidebarTeam } from './sidebar-live';

// The strip of tabs above every page, on a computer (#5035, #5171): every chat the person opens is a tab, private Conversations, Team
// chats and new chats together, and so is every Plan board, Kanban board and whiteboard, so going back to one is one press from any
// page. A tab is a link to its own page, opened as a row of a list opens it: only the page on screen is loaded and followed live, and
// what the others say of themselves comes with the side panel's own poll. The other places (Agents, Inbox, Numbers, Settings, the lists
// of boards) have no tab, and draw the strip while any is open. Hermes Desktop's strip (components/pane-shell/tree), but for one thing
// Omar asked for: there a plain press takes the place of the chat on screen, and here each gets its tab. The list itself is
// app/chat-tabs-store.ts.
type Agent={id:string,name:string,is_default:boolean};
// A press that opens the page here, not in another browser tab or window.
const plainPress=(event:MouseEvent)=>!event.metaKey&&!event.ctrlKey&&!event.shiftKey;
// Each kind of board by the icon and the word the list beside Work has for it (app/work-list.tsx).
const boardKinds={plan:{icon:'calendar',word:'workListPlanBoard'},kanban:{icon:'board',word:'kanbanBoard'},whiteboard:{icon:'branch',word:'workListWhiteboard'}} as const;
const tabDrag='application/x-gtmworks-chat-tab';

type Company={slug:string,company:string,person:string,agents:readonly Agent[],lead?:string,chats:SidebarChat[]|null,team:Record<string,string>,writer:boolean,plan?:boolean,hadTabs?:boolean};

/** `plan`: whether the Company has the Plan board on; `hadTabs`: whether the server was told of tabs (lib/panel-cookies.ts). */
export function ChatTabs(props:Company) {
 // No strip on a phone, nor inside Lead's dock, whose frame shows its one chat: neither adds a tab.
 const narrow=useNarrow(), dock=useSyncExternalStore(noChange,inDockFrame,()=>false);
 return narrow||dock?null:<Strip {...props}/>;
}

function Strip({slug,company,person,agents,lead,chats:drawnChats,team:drawnTeam,writer,plan=false,hadTabs=false}:Company) {
 const {t}=useI18n(); const router=useRouter(); const menuId=useId(); const mac=useMac();
 const store=chatTabs(person,company);
 const {tabs:kept,closed:keptClosed,here:shown,waiting,read}=useSyncExternalStore(store.subscribe,store.get,()=>nothingShown);
 // The tab of the page on screen, by its address, or by what the Plan board's page inside says it shows. `comes`: a board not named yet.
 const path=usePathname(); const onPlan=path===`/c/${slug}/plan`||path.startsWith(`/c/${slug}/plan/`), onKanban=path===`/c/${slug}/work/kanban`;
 const {own,comes}=useOwnTab(slug,lead);
 const here=comes?null:shown;
 // The page beside it (#5172, app/beside.tsx) has its tab too, and the pages of the pairs kept have their names read with the tabs'.
 const {guest,used,leaving}=useBeside(); const other=guest?.key??null; const pairsKept=besideKept(person,company); const {pairs}=useSyncExternalStore(pairsKept.subscribe,pairsKept.get,()=>nothingKept);
 const place=useShellPlace(); const renamed=useAgentRenames(); const states=useAgentStates();
 const polled=useSidebarChats(); const list=polled!==undefined?polled:drawnChats; const answered=useSidebarTabs();
 const news=useSidebarTeam()??drawnTeam; const refresh=useSidebarRefresh(); const boards=useSidebarBoards(); const listed=useBoards(company)?.boards; const planOn=useAddonOn(company,'plan-board',plan); const addressItems=useAddressItems('chatTabsBrowserTab'), besideItem=useBesideItem();

 // Whether a tab's chat is still the person's to open: the list or the poll's answer holds it, or its Agent is one they see; and a
 // board, as the poll's answer says. The Kanban page on screen has read its boards' names itself.
 const boardName=(key:string)=>{ const board=tabBoard(key); return (onKanban&&board?.kind==='kanban'?listed?.find(one=>one.slug===board.id)?.name:undefined)??boards?.[key]; };
 const chatOf=(key:string)=>{ const id=tabConversation(key); return id?list?.find(chat=>chat.id===id)??answered?.[id]??undefined:undefined; };
 const agentOf=(tab:ChatTab)=>chatOf(tab.key)?.agent??tabAgent(tab.key)??(isNewChat(tab.key)?lead:tab.agent);
 const availability=(tab:ChatTab):'known'|'unknown'|'gone'=>{
  const id=tabConversation(tab.key);
  if(tabBoard(tab.key)) return boards?.[tab.key]===null?'gone':boardName(tab.key)===undefined?'unknown':'known';
  if(id) return answered?.[id]===null?'gone':chatOf(tab.key)?'known':'unknown';
  // An Agent the poll lists and this page was not drawn with yet is one just shown to them (#5795): another device may have its tab.
  const agent=agentOf(tab); return !agents.length?'unknown':agents.some(one=>one.id===agent)?'known':agent&&states(agent)?'unknown':'gone';
 };
 // A Plan board's tab is kept and not drawn while the Company has the Plan board off.
 const drawable=(tab:ChatTab)=>{ const board=tabBoard(tab.key); return board?board.kind!=='plan'||planOn:!!tabConversation(tab.key)||!!agents.length; };
 const tabs=kept.filter(tab=>availability(tab)!=='gone'&&drawable(tab)), closed=keptClosed.filter(drawable);

 useLayoutEffect(()=>{ if(!comes) store.show(own?{key:own}:null); },[store,own,comes]);
 useLayoutEffect(()=>()=>store.show(null),[store]);
 useLayoutEffect(()=>{ if(other) store.beside(other); },[store,other]);
 // What another device did (#5795) comes with the side panel's poll.
 const install=useSidebarOpenTabs();
 useEffect(()=>{ askForOpenTabs(store.revision); return ()=>askForOpenTabs(null); },[store]);
 useEffect(()=>{ if(install) store.take(install); },[store,install]);
 // The Conversations and the boards asked for with the side panel's poll: every tab's, what may be opened again, and one just opened.
 const paired=pairs.flatMap(pair=>[pair.left,pair.right]).map((key):ChatTab=>({key}));
 const every=[...waiting,...kept,...closed,...paired].filter(drawable);
 const asked=[...new Set(every.flatMap(tab=>tabConversation(tab.key)??[]))].join(' '), askedBoards=[...new Set(every.flatMap(tab=>tabBoard(tab.key)?[tab.key]:[]))].join(' ');
 useLayoutEffect(()=>{ askForTabs(asked?asked.split(' '):[],askedBoards?askedBoards.split(' '):[]); return ()=>askForTabs([],[]); },[asked,askedBoards]);
 const lost=useRef(new Set<string>());
 useEffect(()=>{
  store.settle(waiting.filter(tab=>availability(tab)==='known'),waiting.filter(tab=>availability(tab)==='gone'&&tab.key!==here).map(tab=>tab.key));
  // One answer takes a tab away once: restored in another window since, its tab is back, and waits for a newer answer.
  for(const key of lost.current) if(availability({key})!=='gone') lost.current.delete(key);
  const now=[...kept,...closed].flatMap(tab=>availability(tab)==='gone'&&!lost.current.has(tab.key)?[tab.key]:[]);
  for(const key of now) lost.current.add(key);
  if(now.length) store.lose(now);
 });
 // A chat nobody has told this page of yet is asked for at once, once, and so is a board; a chat just opened is asked for by the list (app/recent-chats.tsx).
 const open=here&&tabConversation(here); const once=useRef(new Set<string>());
 useEffect(()=>{
  const unknown=[...asked.split(' ').filter(id=>id&&id!==open&&answered?.[id]===undefined&&!list?.some(chat=>chat.id===id)),...askedBoards.split(' ').filter(key=>key&&boards?.[key]===undefined)].filter(one=>!once.current.has(one));
  if(!unknown.length||!refresh) return;
  for(const one of unknown) once.current.add(one);
  refresh();
 },[asked,askedBoards,open,answered,boards,list,refresh]);
 // The Kanban boards changed on this page, renamed or archived in their switcher: what the poll last said of them is asked again.
 const changed=(listed??[]).map(board=>`${board.slug} ${board.name}`).join('\n'); const heard=useRef(changed);
 useEffect(()=>{ if(heard.current===changed) return; const first=!heard.current; heard.current=changed; if(!first) refresh?.(); },[changed,refresh]);

 // The tab pressed is marked at once, while its page is on its way.
 const hrefOf=useCallback((key:string)=>`/c/${slug}/${key}`,[slug]); const pathOf=(key:string)=>hrefOf(key).split('?')[0];
 const [pressed,setPressed]=useState<string|null>(null); const opening=usePageBeingOpened();
 const current=pressed&&opening===pathOf(pressed)?pressed:used==='guest'&&other?other:here; const at=tabs.findIndex(tab=>tab.key===current);
 const [going,startGoing]=useTransition(); const gone=useRef<string|null>(null);
 // A page asked for from here has landed or was given up, as a link's (lib/link.tsx).
 useEffect(()=>{ if(going||!gone.current) return; if(pageBeingOpened()===gone.current) setPageBeingOpened(null); gone.current=null; },[going]);
 // A board opened from the page that shows its kind already: the Plan board's page inside goes there itself (lib/plan-board-open), and
 // the Kanban page changes its address alone, as its own switcher does. Not while another page is on its way: it is the router's to give up.
 const away=opening!==null&&opening!==path;
 const inPlace=(key:string)=>!away&&(onPlan?key==='plan'||tabBoard(key)?.kind==='plan':onKanban&&key.startsWith('work/kanban?'));
 const goHere=(key:string)=>{
  if(takenBeside(hrefOf(key))) return true;
  if(!inPlace(key)) return false;
  if(onPlan) return boardGoes(hrefOf(key));
  if(hrefOf(key)!==`${location.pathname}${location.search}`) history.pushState(null,'',hrefOf(key));
  return true;
 };
 const goTo=(key:string)=>{
  if(key===current) return;
  // What is being written in a box is left as a press on the tab leaves it: a name typed there is saved.
  for(const page of [document,document.activeElement instanceof HTMLIFrameElement?document.activeElement.contentDocument:null]) { const box=page?.activeElement; if(box&&box!==page?.body&&!strip.current?.contains(box)) (box as HTMLElement).blur?.(); }
  if(isNewChat(key)) askComposerFocus(hrefOf(key)); else askChatFocus(hrefOf(key));
  if(goHere(key)) return;
  if(away||pathOf(key)!==path) { setPressed(key); setPageBeingOpened(pathOf(key)); gone.current=pathOf(key); }
  startGoing(()=>router.push(hrefOf(key)));
 };

 // The focus follows a tab that the keyboard moved, and goes on from one it closed, once the strip is drawn again.
 const strip=useRef<HTMLUListElement>(null); const focus=useRef<string|null>(null);
 const linkOf=(key:string|null)=>key===null?null:strip.current?.querySelector<HTMLAnchorElement>(`[data-tab="${CSS.escape(key)}"] > a`)??null;
 useLayoutEffect(()=>{ if(focus.current!==null) linkOf(focus.current)?.focus(); focus.current=null; },[kept]);
 const [said,setSaid]=useState('');

 const close=(keys:string[])=>{
  if(!keys.length) return;
  // A page of the two on screen (#5172): its side goes with its tab, and the other page stays.
  if(other&&!leaving) {
   const both=!!here&&keys.includes(here);
   if(keys.includes(other)) closeSide('guest'); else if(both) { store.change(state=>closeTabs(state,keys)); closeSide('window'); return; }
   if(!both) { store.change(state=>closeTabs(state,keys)); return; }
  }
  const next=afterClosing({tabs,closed},keys,current);
  if(strip.current?.contains(document.activeElement)) focus.current=next;
  store.change(state=>{ const left=closeTabs(state,keys); return next&&isTab(next)&&keys.includes(current??'')?openTab(left,{key:next}):left; });
  if(next) goTo(next);
 };
 const reopen=()=>{ const back:{key?:string}={}; store.change(state=>{ const last=reopenTab(state,drawable); back.key=last?.key; return last?.state??state; }); if(back.key) goTo(back.key); };
 const move=(key:string,to:number)=>{
  const from=tabs.findIndex(tab=>tab.key===key); if(from<0||to<0||to>=tabs.length||to===from) return;
  store.change(state=>moveTab(state,key,state.tabs.findIndex(tab=>tab.key===tabs[to].key)));
  setSaid(t('chatTabsMoved',titleOf(tabs[from]),to+1,tabs.length));
 };

 const nameOf=(id?:string)=>{ const agent=agents.find(one=>one.id===id); return agent?shownName(renamed,agent.id,agent.name):''; };
 // A board whose name is not read yet goes by its kind.
 const kindOf=(key:string)=>{ const board=tabBoard(key); return board?boardKinds[board.kind]:null; };
 const boardTitle=(tab:ChatTab)=>{ const name=boardName(tab.key), kind=kindOf(tab.key); return kind&&(name||(name===''&&kind===boardKinds.whiteboard?t('workListUntitled'):t(kind.word))); };
 const titleOf=(tab:ChatTab)=>boardTitle(tab)||(tabConversation(tab.key)?chatOf(tab.key)?.title||nameOf(tab.agent)
  :isNewChat(tab.key)?t(tab.key.endsWith('?new=agent')?'newAgent':'newChat'):t('chatTabsTeam',nameOf(agentOf(tab))));
 // What the two sides and the search box call each page (app/beside-carry.ts).
 const called:Record<string,PageName>=Object.fromEntries([...every,...[here,other].flatMap(key=>key?[{key}]:[])].map(tab=>[tab.key,{title:titleOf(tab),icon:kindOf(tab.key)?.icon,agent:agentOf(tab),...(availability(tab)==='gone'?{gone:true}:{})}])); const calledNow=JSON.stringify(called);
 useLayoutEffect(()=>pageNames.set(JSON.parse(calledNow) as Record<string,PageName>),[calledNow]);
 // A page that is neither a chat nor a board has no strip while no tab is open; until this browser's list is read, it has what the server was told.
 const drawn=!!own||comes||(read?tabs.length>0:hadTabs);
 // The open tab stays in view: when it changes, when the titles beside it are read, and when the window is made narrower.
 const titles=tabs.map(titleOf).join('\n');
 useLayoutEffect(()=>{ linkOf(current)?.parentElement?.scrollIntoView({block:'nearest',inline:'nearest'}); },[current,titles]);
 useEffect(()=>{
  const all=strip.current; if(!all) return;
  const watch=new ResizeObserver(()=>all.querySelector('.is-current')?.scrollIntoView({block:'nearest',inline:'nearest'}));
  // The strip and not its list, which is as wide as its titles: a name read while a whiteboard measures its nodes would be a size told a frame late (#5215).
  watch.observe(all.parentElement!); return ()=>watch.disconnect();
 },[drawn]);
 useEffect(()=>{ if(read) keepTabsDrawn(slug,tabs.length?person:null); },[read,slug,person,tabs.length]);
 // How a chat stands, as the list marks it. The one on screen is never unread, nor one just left, until a newer list says so.
 // A Team chat's news comes apart from the list, by its Agent.
 const heardOf=(key:string)=>key.startsWith('team/')?news[tabAgent(key)??'']:list;
 const [left,setLeft]=useState<{here:string|null,over:ReadonlyMap<string,unknown>}>({here,over:new Map()});
 const readSince=(key:string)=>left.over.has(key)&&left.over.get(key)===heardOf(key);
 if(left.here!==here) setLeft({here,over:new Map([...[...left.over.keys()].filter(readSince),...(left.here?[left.here]:[])].map(key=>[key,heardOf(key)]))});
 const standing=(tab:ChatTab):Standing=>{
  const read=tab.key===here||tab.key===other||readSince(tab.key); const chat=chatOf(tab.key);
  if(chat) return standingOf({...chat,unread:!read&&chat.unread},person);
  if(tabConversation(tab.key)||isNewChat(tab.key)||tabBoard(tab.key)) return '';
  const agent=agentOf(tab)??'', state=states(agent);
  return state==='waiting'?'waiting':state==='working'?'working':!read&&news[agent]?'finished':'';
 };

 // By the key's place, so an Arabic keyboard has them too, and before the message box, which gets no letter of them.
 const act=useRef<(event:KeyboardEvent)=>(()=>void)|null>(()=>null);
 useEffect(()=>{ act.current=event=>{
  if(event.isComposing||event.altKey===mac||event.ctrlKey!==mac||event.metaKey!==mac||document.querySelector('dialog:modal')||event.view?.document.querySelector('dialog:modal')) return null;
  const once=(run:()=>void)=>()=>{ if(!event.repeat) run(); }; const step=(by:number)=>()=>{ if(tabs.length) goTo(tabs[at<0?by>0?0:tabs.length-1:(at+by+tabs.length)%tabs.length].key); };
  if(event.code==='KeyT') return event.shiftKey?once(reopen):writer?once(()=>goTo(newChatOf({tabs,closed}))):null;
  if(event.shiftKey) return null;
  return event.code==='KeyW'?once(()=>{ if(at>=0) close([tabs[at].key]); }):event.code==='BracketRight'?step(1):event.code==='BracketLeft'?step(-1):null;
 }; });
 useEffect(()=>{
  const key=(event:KeyboardEvent)=>{ const run=act.current(event); if(!run) return; event.preventDefault(); event.stopPropagation(); run(); };
  return takeTabKeys(key);
 },[]);

 // Carried by the mouse: `to` is the gap the tab would go in, before the tab of that number.
 const [carried,setCarried]=useState<{key:string,to:number|null}|null>(null);
 const over=(event:DragEvent)=>{
  if(!carried) return;
  event.preventDefault(); event.dataTransfer.dropEffect='move';
  const gap=[...event.currentTarget.children].findIndex(one=>{ const box=one.getBoundingClientRect(); return event.clientX<box.left+box.width/2; });
  const to=gap<0?tabs.length:gap; if(to!==carried.to) setCarried({...carried,to});
 };
 const drop=(event:DragEvent)=>{
  if(!carried) return;
  event.preventDefault(); const from=tabs.findIndex(tab=>tab.key===carried.key);
  if(carried.to!==null) move(carried.key,carried.to>from?carried.to-1:carried.to);
  setCarried(null);
 };
 const keys=(tab:ChatTab,index:number)=>(event:ReactKeyboardEvent)=>{
  if(!event.altKey||event.ctrlKey||event.metaKey||event.key!=='ArrowLeft'&&event.key!=='ArrowRight') return;
  event.preventDefault(); const to=index+(event.key==='ArrowRight'?1:-1);
  if(to>=0&&to<tabs.length) focus.current=tab.key; move(tab.key,to);
 };

 const {open:menuOpen,box,button,pop,close:closeMenu,keys:menuKeys,toggle,under,of:row}=useMoreMenu({area:'.chat-tabs',row:'.chat-tab'});
 // Its button's is the open chat's; a right-click's is the tab's under the pointer.
 const of=under?current:row?.dataset.tab; const ofAt=tabs.findIndex(tab=>tab.key===of);
 const items:MoreMenuItem[]=[...(ofAt<0?[]:[...besideItem(tabs[ofAt].key),
  {key:'close',icon:'x' as const,label:t('chatTabsClose'),run:()=>close([tabs[ofAt].key])},
  {key:'others',icon:'x' as const,label:t('chatTabsCloseOthers'),off:tabs.length<2,run:()=>close(tabs.filter((_,index)=>index!==ofAt).map(tab=>tab.key))},
  {key:'right',icon:'x' as const,label:t('chatTabsCloseRight'),off:ofAt===tabs.length-1,run:()=>close(tabs.slice(ofAt+1).map(tab=>tab.key))}]),
  {key:'all',icon:'x',label:t('chatTabsCloseAll'),off:!tabs.length,run:()=>close(tabs.map(tab=>tab.key))},
  {key:'reopen',icon:'restore',label:t('chatTabsReopen'),off:!closed.length,apart:true,run:reopen},
  ...(ofAt<0?[]:addressItems(hrefOf(tabs[ofAt].key)))];
 const fresh=newChatOf({tabs,closed}); const chord=(key:string)=>`${mac?'Meta+Control':'Alt'}+${key}`;
 // Lead's dock starts under the strip while it is drawn (app/shell/chat-tabs.css).
 const nav=useRef<HTMLElement>(null);
 useLayoutEffect(()=>markHolder(nav.current,'.app-layout','data-tabs'),[drawn]);
 if(!drawn) return null;
 return <nav ref={nav} className="chat-tabs" aria-label={t('chatTabs')}>
  <ul ref={strip} className="chat-tabs__list" onDragOver={over} onDrop={drop} onDragLeave={event=>{ if(carried&&!event.currentTarget.contains(event.relatedTarget as Node|null)) setCarried({...carried,to:null}); }} onWheel={event=>{ if(!event.deltaX&&!event.shiftKey) event.currentTarget.scrollLeft+=event.deltaY; }}>
   {tabs.map((tab,index)=>{ const title=titleOf(tab), how=standing(tab), kind=kindOf(tab.key);
    return <li key={tab.key} data-tab={tab.key} data-beside={tab.key} data-beside-name={title} draggable className={`chat-tab${index===at?' is-current':''}${tab.key!==current&&(tab.key===other||guest&&tab.key===here)?' is-beside':''}${carried?.key===tab.key?' is-carried':''}${carried?.to===index?' is-before':''}${carried?.to===tabs.length&&index===tabs.length-1?' is-after':''}`}
     onDragStart={event=>{ event.dataTransfer.setData(tabDrag,tab.key); event.dataTransfer.effectAllowed='move'; setCarried({key:tab.key,to:null}); }} onDragEnd={()=>setCarried(null)}
     onMouseDown={event=>{ if(event.button===1) event.preventDefault(); }} onAuxClick={event=>{ if(event.button!==1) return; event.preventDefault(); close([tab.key]); }}>
     <Link href={hrefOf(tab.key)} draggable={false} title={title} aria-current={index===at?'page':tab.key===other||guest&&tab.key===here?'true':undefined} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" onKeyDown={keys(tab,index)}
      onClick={event=>{ if(plainPress(event)) setPressed(tab.key); }} {...inPlace(tab.key)?{open:async()=>goHere(tab.key)?null:hrefOf(tab.key)}:{}}>
      {kind?<ShellIcon name={kind.icon}/>:<AgentFace agent={tab.key===here&&isNewChat(tab.key)?place.agent??agentOf(tab):agentOf(tab)} size={16}/>}
      <bdi dir="auto" className="chat-tab__t">{title}</bdi>{kind&&title!==t(kind.word)&&<span className="sr-only">{t(kind.word)}</span>}<StandingMark stands={how}/></Link>
     <button type="button" className="chat-tabs__btn chat-tab__x" aria-label={t('chatTabsCloseOne',title)} title={t('chatTabsClose')} onClick={()=>close([tab.key])}><ShellIcon name="x"/></button>
    </li>; })}
  </ul>
  {writer&&<Link className="chat-tabs__btn" href={hrefOf(fresh)} aria-label={t('newChat')} title={t('newChat')} aria-keyshortcuts={chord('T')} onClick={event=>{ if(plainPress(event)) askComposerFocus(hrefOf(fresh)); }}><ShellIcon name="plus"/></Link>}
  <div ref={box} className="more-menu chat-tabs__menu">
   <button ref={button} type="button" className="chat-tabs__btn" aria-label={t('chatTabsMore')} title={t('chatTabsMore')} aria-haspopup="menu" aria-expanded={under} aria-controls={menuOpen?menuId:undefined} onClick={toggle}><ShellIcon name="dots"/></button>
   {menuOpen&&<div ref={pop} className="menu more-menu__pop" id={menuId} role="menu" aria-label={t('chatTabsMore')} onKeyDown={menuKeys}><MoreMenuItems items={items} close={closeMenu}/></div>}
  </div>
  <span className="sr-only" role="status">{said}</span>
 </nav>;
}
