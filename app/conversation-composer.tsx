'use client';
import { writesMessage } from '@/lib/skill-invocation.mjs';
import { hasThing, type BoardCarried } from '@/lib/carried-boards.mjs';
import { readOrder } from '@/lib/read-order';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { later } from '@/lib/later';
import { createPortal } from 'react-dom';
import { usePathname, useSearchParams } from 'next/navigation';
import { prefersReducedMotion } from '@/lib/motion';
import { holdFocus } from '@/lib/held-focus';
import { takeStrayKeys } from '@/lib/message-letters';
import { pastedWords, pictureOfWords } from '@/addons/plan-board/public/pasted-words.mjs';
import { askComposerFocus, keepLetter, onComposerFocus, ownKeyboard, takeComposerFocus, takeComposerPaste, takeLetters, writtenIn } from '@/lib/composer-focus';
import { commandList, insertToken, mentionedAgent, referenceAtCaret, tokenAtCaret } from '@/lib/composer-mentions.mjs';
import { holdsWords, searchFold, startsWords } from '@/lib/arabic-search.mjs';
import { begunFirst, meant, named } from '@/addons/plan-board/public/meant.mjs';
import { referenceText } from '@/lib/reference-text.mjs';
import { isRedo, isUndo, undoHistory } from '@/lib/composer-undo.mjs';
import { completedShortcode } from '@/lib/emoji-shortcodes.mjs';
import { useAgentAbouts } from '@/app/agent-abouts';
import { useCallableAgents, useComposerPlace, type CallableAgent } from '@/app/composer-place';
import { newId } from '@/lib/new-id';
import { loadEmojiTable, loadedEmojiTable } from '@/lib/emoji-table';
import { useReportTyping } from '@/lib/live-runs';
import { AgentsOlder, agentsOlder } from '@/app/agents-older';
import { useI18n } from '@/lib/i18n-client';
import { faceStateWords, type AgentFaceState } from '@/lib/agent-face-states';
import { useAgentStates } from './sidebar-live';
import { ShellIcon } from '@/components/shell-icon';
import { dictating, ReadRepliesLine, ReadRepliesSwitch, requestNamesOf, stopReading } from './read-aloud';
import { markDictating, useLiveVoice } from './live-voice';
import { AgentFace } from '@/components/agent-face';
import { playMoment } from '@/components/face-life';
import { messageTooLong } from '@/lib/message-length.mjs';
import { citesOf, withCites, type Cite } from '@/lib/cites.mjs';
import { conversationFilesProblem, fileRefusal, imageTypes, isThumbnail, maxBytes, maxFiles, maxLinks, pasteAttachChars, pastedContentName, turnFileRefusal, turnFilesProblem } from '@/lib/attachments.mjs';
import { DropLayer, FilePreview, FileTile, LinkField, LinkPreview, LinkTile, pastedImage, sizeLabel } from './composer-attachments';
import { PreviewDialog } from './preview-dialog';
import { useComposerDictation, type DictationTarget } from './composer-mic';
import type { Accepted } from '@/lib/sending';
import { useFitBox } from '@/lib/fit-box';
import { earlyEnterBox, earlyEnterKept, earlyEnterTaken } from '@/lib/early-enter';
import { useKeepsPage, wordsKept } from '@/lib/quiet-moment';
import { claimDrafts, draftOwnedBy, keepDraft, keepDraftFiles, keepSending, readDraft, readDraftFiles, type KeptDraft } from '@/lib/unsent-draft';
import { commandUses, countCommandUse } from '@/lib/command-notes';
import { useBoxFloat } from '@/app/floating-box';
import { signInHref } from '@/app/session-lost';
import { ChatDropLayer, LinkChatPicker, LinkedChatPreview, LinkedChatTile, useChatLinks, type LinkedChat } from '@/app/conversation/linked-chat';
import { tellMoved } from '@/lib/chat-choice';
import { useChatLinkStore } from '@/app/conversation/linked-chat-row';
import { CarriedChips, CarriedDropLayer, keysOf, useCarried, type CarryChat } from '@/app/conversation/carried';
import { QuickHelp } from '@/app/conversation/quick-help';
import { CiteEditor, CiteTile, useCites } from '@/app/conversation/cite-tile';
import { AnswerTile, useAnswer } from '@/app/conversation/answers';
import { useMentions, type MentionReader, type MentionSource, type Picked } from '@/app/conversation/mentions';
import { PersonFace } from '@/app/person-face';
import type { Answered } from '@/lib/team-chat-marks.mjs';

// Loaded when drawn, so a composer outside a Company's pages loads neither.
const ConnectApps=later(()=>import('./plus-menu-apps'),file=>file.default);

// The reference's composer (design-reference: composerHTML): one rounded box with the "+" button, the text, the
// microphone and the send arrow. The microphone dictates (#160, app/composer-mic.tsx) for the Agent named by `voice`; a
// box drawn without one (outside a Company) keeps the button, marked "Soon".
// The "+" menu (#153; design-reference: plusMenuHTML) calls the Agents this Member sees, as the sidebar lists them
// (CallableAgentsProvider). Connect apps reads the page's Company (ComposerPlaceProvider, from the Shell); a composer
// drawn outside it has none. The "+" menu names no model: a Conversation runs on its Agent's, or on the one picked for it under
// the box (#5604, app/conversation/chat-choice.tsx).
// Images go with a message (#155; design-reference: plusMenuHTML's attach, filesHTML, syncFiles): "Attach a file" in
// the "+" menu opens the picker, each chosen image is a thumbnail of itself above the field (#1327), its chip under it with a
// cross that takes it off and gives the focus back, and Send is on with a file and no text. `attach` names whether this composer may carry them. What may
// be attached is decided once for the composer and the route
// (lib/attachments.mjs, conversationFilesProblem), and a refused pick says why in one line under the box.
// `anyFile`: the box of a chat, a new one's too, whose Turns run on the Engine's socket (#1494, #1511; design-reference-conversation: 1-box-draft-attachments),
// so it takes any file, by the picker, by dropping files anywhere on the Conversation, and by pasting an image; a paste
// longer than pasteAttachChars becomes one "Pasted content" file; and the "+" menu adds a link. Each is a tile over the
// words (app/composer-attachments.tsx) whose preview opens in the strip over the box. A file past the limits is left out,
// and one line says which and why; the rest are attached. `agent` names the Agent in their lines.
// `links` (#2084): whether the "+" menu adds a link beside the files; a Team chat's box takes files and no link.
// One send key per message: a refused message sent again as it was keeps its key, so a double click or a retry runs once; any other message gets a new key.
// While the Agent works (design-reference: syncComposer), an empty box turns the send arrow into a stop square for a
// person allowed to stop the run (`stop`); typed text is still sent, and waits for the current reply.
// `focus` opens the box focused ("New agent" opens Lead's chat ready to type, #13). A new chat opened with "N" (app/new-chat-key)
// focuses the box once its page has landed.
// `ref` takes a sentence pressed in an empty chat (`insert`): it follows any text already typed, on its own line, and the
// box is focused at its end. While a message is on its way the box keeps that message and takes no sentence.
// Typing "@" or "/" at the start of the message or after a space opens the suggestion list (#154; design-reference:
// updatePop, mentionMenu): the Agents this Member sees; "/" offers the Commands. Its keys are the reference's: Arrow keys move and wrap, Enter or Tab picks in place of the token with one
// space after it, Escape closes and keeps the text, and Enter sends only when the list is closed. Opening the list
// closes the "+" menu and the other way round.
// `drawn`: the place draws a message the moment it is sent (#756), so the box lets it go then, and a refused send puts it
// back, with its files and its send key, beside the line that says why.
// `insert` adds a sentence after what is typed; `fill` puts it in the field in place of what is typed (#205's "Try
// writing", design-reference: the routine-example case), the caret at its end. Neither sends.
// `draft` names the place whose unsent message the box keeps in this browser for its person (#1478,
// design-reference-conversation: 1-box-draft-attachments, "The unsent message, kept"; lib/unsent-draft): a Conversation, a
// Team chat. What the box holds is written as it changes and comes back when the place opens again, with one line at the
// box's top, "Restored your unsent message", and Undo, which empties the box. An attachment whose file the browser no
// longer holds is named on a second line, with the picker. Either line goes at the person's next change. A box drawn
// with no place, or outside a Company, keeps nothing; its caller keys the box by the place, so another place opens
// another box.
// #1468, as Hermes Desktop's composer has them (composer/index.tsx, composer-input-history.ts, undo-history.ts,
// use-emoji-completions.ts). `history` is what the person sent before in this Conversation, the newest first: Up in an
// empty box brings the newest, Up again the one before, Down walks back to what the box held. While the box holds text
// of its own, or a recalled message once changed, Up and Down move the caret. The box keeps its own undo and redo
// (lib/composer-undo.mjs): Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z or Ctrl+Y step through typing (a burst at a time), a paste, a
// picked entry, a sentence put in, a recalled message and an emoji; a sent message starts it over. A `:shortcode:` turns
// into its emoji as its closing colon is typed (lib/emoji-shortcodes.mjs), and an undo gives the shortcode back.
// `later`: words given back to the person (a steer let go as Stop is on its way, #1837) go in once the box is free; a
// suggestion pressed while it sends is left, as ever. `files` (#5168): those the words went with come back beside them.
// `read`: the words in the box now, as a queued message taken in to be edited leaves them aside (#1500). `took`: the message on
// its way was taken, told by a page that leaves for its Conversation without ending the send (#4239): nothing of it is kept.
// `start` puts a command first in a box opened for it (app/said-command.ts): an unsent message the box holds waits aside and
// comes back once the command is sent, or with Undo.
// `cite` (#5034): words selected in an Agent's reply, held as a tile over the words, its comment open to be written. A cite
// travels as lines of the message itself (lib/cites.mjs), so the message as it is sent, kept or refused holds its cites, and
// the box takes them out of it as it comes back. While a message is on its way a new one waits for the box, as words do.
// `answer` (#5083): the message of a Team chat the box answers, held and kept the same way, one at a time.
// `members` (#5084): the Members a Team chat's "@" lists before the Agents. One picked is mentioned while their name stays as it
// was put in; the message holds them as it holds the one it answers (app/conversation/mentions.tsx).
export type MessageBoxHandle={cite:(cite:Omit<Cite,'comment'>)=>void,answer:(to:Answered)=>void,insert:(sentence:string,later?:boolean,files?:readonly File[])=>void,fill:(sentence:string)=>void,start:(command:string)=>void,read:()=>string,took:()=>void,say:(sentence:string)=>void};
// design-reference: flySend. On every send, a copy of the arrow starts over the button, in the open dialog that holds
// the composer or the page, and leaves upward; it is gone 420 milliseconds later and never takes the pointer, the keyboard or a screen
// reader's attention. With reduced motion there is none.
type Flight={id:number,host:Element,left:number,top:number,width:number,height:number};
let flightCount=0;
function useSendFlights() {
 const [shown,setShown]=useState<Flight[]>([]);
 const timers=useRef(new Set<ReturnType<typeof setTimeout>>());
 useEffect(()=>{ const pending=timers.current; return ()=>pending.forEach(clearTimeout); },[]);
 const fly=(button:HTMLElement|null)=>{
  if(!button||prefersReducedMotion()) return;
  const {left,top,width,height}=button.getBoundingClientRect(); if(!width) return;
  const flight={id:++flightCount,host:button.closest('dialog[open]')??document.body,left,top,width,height};
  setShown(current=>[...current,flight]);
  const timer=setTimeout(()=>{ timers.current.delete(timer); setShown(current=>current.filter(other=>other.id!==flight.id)); },420);
  timers.current.add(timer);
 };
 const drawn=shown.map(({id,host,left,top,width,height})=>createPortal(<span key={id} className="gw send-fly" aria-hidden="true" style={{left,top,width,height}}><ShellIcon name="send"/></span>,host,String(id)));
 return {fly,drawn};
}
// The Commands "/" offers (design-reference: CMDS), the same list the "+" menu names (#159; lib/composer-mentions.mjs
// commandList): an Administrator's only, read from the composer's place (#1202).
type Command={command:string,label:string,agent?:string};
// The Engine's commands and the Agent's Skills a private Conversation's "/" offers (#1490): read from gtmworks each time
// the list opens (`SlashSource`), already filtered by the person's Role, so a Skill added to the Agent is there with no
// restart and nothing the person may not run reaches the page. Each name begins with "/".
type SlashEntry={name:string,description:string,usage?:number};
export type SlashList={commands:SlashEntry[],skills:SlashEntry[],version?:string};
// `complete` (#1509, A38): what can follow the command typed at the start of the message, the Engine's own completion of
// the words up to the caret, as gtmworks filtered it for the person's Role; `from` is where a picked one takes their place.
type CommandArgument={text:string,description:string};
// `changed` (#5068): the list again once the Engine says its Skills or commands are others than those of `since`, the
// `version` of the list drawn, asked again until it answers; null once let go. Asked only while the list is open.
export type SlashSource={read:()=>Promise<SlashList|null>,changed?:(since:string,signal:AbortSignal)=>Promise<SlashList|null>,complete?:(typed:string)=>Promise<{items:CommandArgument[],from:number}|null>};
// "@" in a private Conversation (#1501; design-reference-conversation: 2-commands-skills-search, "“@” and references"):
// the files, folders and images of one folder of the Agent's own work folder, and its tools, read from gtmworks each time
// "@" opens on a folder (`ReferenceSource`), and a link typed after the "@". A reference picked is a chip at the box's
// top, sent before the words as the Engine's own reference (lib/reference-text.mjs), which the server checks again.
type ReferenceKind='file'|'folder'|'image'|'url'|'tool';
export type Reference={kind:ReferenceKind,value:string,description?:string};
type WorkEntry={kind:'file'|'folder'|'image',path:string,name:string};
export type ReferenceList={entries:WorkEntry[],tools:{name:string,description:string}[]};
export type ReferenceSource={read:(folder:string)=>Promise<ReferenceList|null>};
// What a send answers: the failure's key, or that it went, with what the Engine took it as where the place knows (#1496);
// or (#1490) a command the person's Role does not allow (`blocked`, the line that says who can run it, the message back in
// the box with Send off until the command is taken out), or words the Engine gave for the box (`fill`).
// `queued` (#1500, #1511): the message waits in the queue above the box for its own Turn; it went, and what the Engine
// took it as is known once the queue hands it over (null when it leaves the queue unsent, or another tab sent it).
export type Sent=string|null|{accepted:Accepted|null}|{queued:Promise<Accepted|null>}|{blocked:string,name:string}|{fill:string};
// `named`: the Agent's name is written after the @, whole or its first word (a token holds no space), so it perks up.
// `entry`: one of the Engine's commands or Skills (#1490), `q` the letters typed after "/", marked in its code.
// `argument`: what can follow a command (#1509), offered once its name and a space are typed.
// `ready`: a ready-made role a new chat's "@" names and no Agent matches (#3238), its card opened on a pick.
export type Suggestion={kind:'agents'|'commands'|'used'|'skills'|'files'|'folders'|'links'|'images'|'tools'|'args'|'ready'|'members',insert:string,member?:MentionReader,agent?:CallableAgent,command?:Command,named?:boolean,entry?:SlashEntry&{skill:boolean},q?:string,reference?:Reference,argument?:CommandArgument,ready?:{id:string,name:string}};
// A new chat's "@" (#3238): the Agent the words call, reported so the page names it before Send, and the ready-made
// roles the Owner may add from the list, each opening its card in the gallery (`open`).
export type MentionStart={called?:(agent:CallableAgent|null)=>void,ready?:{id:string,name:string,words?:string}[],open?:(id:string)=>void};
// "@"'s references (#1501): Files, Folders, Links, Images and Tools, in that order; the two newest of each while nothing is
// typed after the "@", then every one with a word of its name that starts with what is typed. What is typed up to its
// last "/" names the folder listed (`@plans/` lists plans), and an address typed after the "@" is the one link.
const referenceKinds:{kind:Suggestion['kind'],of:WorkEntry['kind']}[]=[{kind:'files',of:'file'},{kind:'folders',of:'folder'},{kind:'images',of:'image'}];
const linkTyped=/^https?:\/\/\S+$/i;
const referenceFolder=(q:string)=>linkTyped.test(q)?null:q.slice(0,Math.max(q.lastIndexOf('/'),0));
function referenceSuggestions(q:string,known:{folder:string,list:ReferenceList}|null):Suggestion[] {
 if(linkTyped.test(q)) return [{kind:'links',insert:'',reference:{kind:'url',value:q}}];
 const folder=referenceFolder(q); const word=q.slice(q.lastIndexOf('/')+1);
 if(!known||known.folder!==folder) return [];
 const matching=<T,>(list:readonly T[],nameOf:(one:T)=>string)=>named(list,word,(one,words)=>startsWords(nameOf(one),words));
 const most=q?20:2;
 const [files,folders,images]=referenceKinds.map(({kind,of})=>matching(known.list.entries.filter(entry=>entry.kind===of),entry=>entry.name).slice(0,most)
  .map(entry=>({kind,insert:'',reference:{kind:entry.kind,value:entry.path}} as Suggestion)));
 const tools=folder?[]:matching(known.list.tools,tool=>tool.name).slice(0,most)
  .map(tool=>({kind:'tools' as const,insert:'',reference:{kind:'tool' as const,value:tool.name,description:tool.description}}));
 return [...files,...folders,...images,...tools];
}
export const referenceIcons={file:'file',folder:'folder',image:'image',url:'link',tool:'bolt'} as const;
const referenceName=(reference:Reference)=>reference.kind==='url'?reference.value.replace(/^https?:\/\//i,''):reference.value.replace(/\/+$/,'').split('/').at(-1)||reference.value;
// design-reference: mentionMenu. A Conversation's "@" offers the Agents the Member sees, "/" their Commands. Each name
// and command is narrowed by what follows the token.
// With the Engine's list (#1490; design-reference-conversation: 2-commands-skills-search): commands only at the start of
// the message, so a later "/" offers Skills alone; each narrowed by the start of its code; the person's most used first
// while nothing is typed after the "/".
function mentionSuggestions(callable:CallableAgent[],commands:Command[],token:{type:string,q:string},engine?:{list:SlashList,atStart:boolean,uses:Record<string,number>}):Suggestion[] {
 // Enter takes the first, so a name that begins with what was typed comes before one that only holds it (#5334).
 const agents=token.type==='@'?begunFirst(named(callable,token.q,(agent,words)=>holdsWords(agent.name,words)),token.q,agent=>agent.name):[];
 const atStart=engine?engine.atStart:true;
 // What follows the "/" is one question to both lists, so it is read on the other keyboard only when neither has it.
 const begins=(name:string,words:string)=>name.slice(1).toLowerCase().startsWith(words);
 const q=token.type==='/'?meant(token.q,words=>atStart&&commands.some(item=>begins(item.command,words))||!!engine&&[...atStart?engine.list.commands:[],...engine.list.skills].some(entry=>begins(entry.name,words))):token.q;
 const matches=token.type==='/'&&atStart?commands.filter(item=>begins(item.command,q)):[];
 const starts=(entry:SlashEntry)=>begins(entry.name,q);
 const own=new Set(commands.map(item=>item.command));
 const engineCommands=token.type==='/'&&engine&&atStart?engine.list.commands.filter(entry=>!own.has(entry.name)&&starts(entry)).map(entry=>({...entry,skill:false})):[];
 const skills=token.type==='/'&&engine?engine.list.skills.filter(starts).map(entry=>({...entry,skill:true})):[];
 // A Skill's use is the Engine's own count (commands.catalog's `usage`); a built-in command's, which the Engine does not
 // count, is the person's own in this browser.
 const uses=engine?.uses??{}; const count=(entry:SlashEntry&{skill:boolean})=>entry.skill?entry.usage??0:uses[entry.name]??0;
 const used=token.type==='/'&&!token.q?[...engineCommands,...skills].filter(entry=>count(entry)>0).sort((one,other)=>count(other)-count(one)).slice(0,3):[];
 const entry=(kind:'used'|'commands'|'skills')=>(each:SlashEntry&{skill:boolean})=>({kind,insert:each.skill?'':`${each.name} `,entry:each,q});
 return [
  ...agents.map(agent=>({kind:'agents' as const,insert:`@${agent.name} `,agent,named:!!token.q&&[agent.name,agent.name.split(/\s/)[0]].some(name=>searchFold(name)===searchFold(token.q))})),
  ...used.map(entry('used')),
  ...matches.map(command=>({kind:'commands' as const,insert:`${command.command} `,command})),
  ...engineCommands.filter(each=>!used.includes(each)).map(entry('commands')),
  ...skills.filter(each=>!used.includes(each)).map(entry('skills')),
 ];
}
const sectionLabels={args:'slashArgumentsFoot',agents:'plusCallAgent',used:'slashMostUsed',commands:'plusCommands',skills:'slashSkills',files:'referenceFiles',folders:'referenceFolders',links:'referenceLinks',images:'referenceImages',tools:'referenceTools',ready:'mentionReady',members:'teamChatMembers'} as const;
// The letters typed after "/" marked at the start of the code (design-reference-conversation: hl).
function marked(code:string,q:string) {
 return q?<>{'/'}<mark className="hl">{code.slice(1,1+q.length)}</mark>{code.slice(1+q.length)}</>:code;
}
// design-reference: updatePop's listbox. A label starts each section; the marked entry carries aria-selected, since the
// field keeps the keyboard and points at it with aria-activedescendant.
// The "/" list of a private Conversation (`slash`, #1490) is the wider one, with the line when nothing starts with the
// typed letters (design-reference-conversation: .menu.sugg, .menu__empty).
// After a command (#1509; design-reference-conversation: .menu__syn): the command over what can follow it, and a foot
// that says one can be picked or other words written.
// `none` (#3238): the word after "@" in a new chat that names no Agent, said in the list's empty line as "/" says its own.
function MentionPop({listId,label,items,index,pick,slash,none,references,after}:{listId:string,label:string,items:Suggestion[],index:number,pick:(at:number)=>void,slash?:{q:string},none?:string,references?:boolean,after?:string}) {
 const {t}=useI18n(); const abouts=useAgentAbouts();
 // Each Agent's state as the sidebar last read it (app/sidebar-live), else the one it was listed with.
 const stateOf=useAgentStates();
 // The option the keys moved to stays in sight in a list that scrolls.
 useEffect(()=>{ document.getElementById(`${listId}-${index}`)?.scrollIntoView({block:'nearest'}); },[listId,index]);
 const rows:ReactNode[]=[]; let section:Suggestion['kind']|undefined;
 items.forEach((item,at)=>{
  if(item.kind!==section&&item.kind!=='args') rows.push(<div key={`label-${at}`} className="menu__label">{t(sectionLabels[item.kind])}</div>);
  section=item.kind;
  const status=item.agent&&(stateOf(item.agent.id)??item.agent.status);
  const about=item.agent?abouts[item.agent.id]:undefined;
  // Idle is what most of them are, so it is not said: only a state that sets an Agent apart is.
  const busy=status&&status!=='idle'?status:undefined;
  rows.push(<button key={`${item.kind}-${at}`} type="button" className="menu__item" role="option" id={`${listId}-${at}`} aria-selected={at===index} tabIndex={-1}
   onMouseDown={event=>event.preventDefault()} onClick={()=>pick(at)}>
   {item.agent&&<><PerkingFace agent={item.agent.id} state={status} named={!!item.named}/>
    <span className="menu__t"><bdi>{item.agent.name}</bdi>{(busy||about)&&<span className="menu__d">{busy&&t(faceStateWords[busy])}{busy&&about&&' · '}{about&&<bdi>{about}</bdi>}</span>}</span></>}
   {item.member&&<><PersonFace className="me__av menu__face" person={item.member.person} name={item.member.name}/><span className="menu__t"><bdi>{item.member.shown}</bdi></span></>}
   {item.command&&<span className="menu__t menu__two"><span className="menu__sub">{t(item.command.label,item.command.agent)}</span><span className="menu__code" dir="ltr">{item.command.command}</span></span>}
   {item.entry&&<>{item.entry.skill&&<span className="menu__ic" aria-hidden="true"><ShellIcon name="spark"/></span>}
    <span className="menu__t menu__two">{item.entry.description&&<span className="menu__sub" dir="auto">{item.entry.description}</span>}<span className="menu__code" dir="ltr">{marked(item.entry.name,item.q??'')}</span></span></>}
   {item.argument&&<span className="menu__t"><span dir="ltr">{item.argument.text}</span>{item.argument.description&&<span className="menu__d" dir="auto">{item.argument.description}</span>}</span>}
   {item.reference&&<><span className="menu__ic" aria-hidden="true"><ShellIcon name={referenceIcons[item.reference.kind]}/></span>
    <span className="menu__t"><bdi dir="auto">{referenceName(item.reference)}</bdi><span className="menu__d">{item.reference.kind==='url'?t('referenceLinkFetch')
     :item.reference.kind==='tool'?<bdi dir="auto">{item.reference.description||item.reference.value}</bdi>:<bdi dir="ltr">{item.reference.value}{item.reference.kind==='folder'?'/':''}</bdi>}</span></span></>}
   {item.ready&&<><span className="menu__ic" aria-hidden="true"><ShellIcon name="userPlus"/></span><span className="menu__t"><bdi>{item.ready.name}</bdi></span></>}
  </button>);
 });
 if(after) return <div className="menu sugg" role="listbox" id={listId} aria-label={t('slashArguments',after)} data-arguments={after}>
  <div className="menu__syn" aria-hidden="true"><span className="menu__code" dir="ltr">{after}</span></div>{rows}
  <div className="menu__foot" aria-hidden="true"><span>{t('slashArgumentsFoot')}</span></div></div>;
 if(references) return <div className="menu sugg" role="listbox" id={listId} aria-label={t('referenceLabel')}>{rows}</div>;
 if(!slash) return <div className="menu" role="listbox" id={listId} aria-label={label}>
  {none&&<div className="menu__empty" role="status"><strong>{t('mentionNone',none)}</strong></div>}{rows}</div>;
 return <div className="menu sugg" role="listbox" id={listId} aria-label={t('slashLabel')}>
  {rows.length?rows:<div className="menu__empty" role="status"><strong>{t('slashNone',`/${slash.q}`)}</strong></div>}
 </div>;
}
// design-reference-orb: perk. The Agent in the @ list perks up each time its name comes to be written after the @.
function PerkingFace({agent,state,named}:{agent:string,state?:AgentFaceState,named:boolean}) {
 const wrap=useRef<HTMLSpanElement>(null); const was=useRef<{agent:string,named:boolean}|null>(null);
 useEffect(()=>{
  const before=was.current; was.current={agent,named};
  if(named&&(before?.agent!==agent||!before.named)) playMoment(wrap.current?.querySelector<HTMLElement>('.face--live'),'perk');
 },[agent,named]);
 return <span aria-hidden="true" ref={wrap}><AgentFace agent={agent} size={24} state={state}/></span>;
}
// The browser's typing edits: consecutive ones are one undo step (#1468); a paste, a drop or a cut is a step of its own.
const typing=/^(insertText|insertCompositionText|insertLineBreak|insertParagraph|deleteContent|deleteWord|deleteSoftLine|deleteHardLine)/;
// Where Up has walked to in the sent messages (-1: not walking), what the box held before the walk started, and the
// sent messages as they were then: one sent meanwhile does not move the walk.
type Walk={at:number,held:string,list:readonly string[]};
const notWalking:Walk={at:-1,held:'',list:[]};
// `after`: the list is what can follow that command (#1509).
type SuggestionList={token:{type:string,q:string,start:number,end:number},items:Suggestion[],index:number,after?:string,none?:string};
// The refusals of a send that a later one can get through (#877): the Engine not reached, at its cap of Runs at once,
// or holding an image it could not let go (#1761), and the main Agent still answering another person here (#3903). A refusal of gtmworks's own (a Viewer, a Conversation not theirs) has no Try again.
const notSent=new Set(['conversationHermesFailed','conversationEngineBusy','conversationImageStray','conversationOthersTurn']);
// Whether the list "/" read holds this command or Skill.
const isListed=(list:SlashList|null,name:string)=>!!list&&[...list.commands,...list.skills].some(entry=>entry.name===name);
const failureOf=(sent:Sent)=>typeof sent==='string'?sent:null;
// `slash` (#1490): the box of a private Conversation or of a Team chat (#4476), whose "/" also lists the Engine's commands and the Agent's Skills the
// person may run (SlashSource). A Skill picked from it is a chip at the box's top (design-reference-conversation:
// .boxchips), sent before the words as "/skill words"; a command is written at the start of the message. A command sent
// that the person's Role does not allow comes back to the box with the line that says who can run it (`blocked`), and
// a command with an attachment or a link is not sent: the line says so, with the press that takes the files off.
// `send`'s last word, `saidByChat`: the chat sends these words itself after a press of the person's (`say`), so they are neither
// the box's edit nor its answer to a question (#4650).
// `sendLabel` names Send where it does something else than send now: while a Turn runs it queues (#1500). `editing`: a
// queued message is in the box (design-reference-conversation: 3-steer-queue-shelf, "Editing queued message"): the line
// inside the top of the box says so, with Cancel, and Send is Save, a check.
export type BoxEditing={line:string,cancel:string,save:string,leave:()=>void};
// `escStops` (#1509, A42): Esc stops the running Turn (`stop`), as Stop does, pressed in the box with no list or help
// open and nothing being edited, or anywhere in the chat outside a field while no menu or dialog covers it. Off where
// the place has no Turn of its own to stop that way (a Card's sheet, the Team chat), and while the Turn waits on its
// person's answer, which Esc must never throw away.
const openBoxes=new Map<string,(words:string)=>void>();
export function MessageBox({placeholder,label,send,stop,steer,sendLabel,editing,focus=false,attach=true,anyFile=false,links:linksOffered=true,agent='',voice,to,drawn=false,shortcuts=false,history,draft,slash,references:referenceSource,mention,linkChats,carry,teamAgent,members,escStops=false,ref}:{/** A Team chat's box: who may be mentioned in it (#5084). */ members?:MentionSource,/** A Team chat's box: the Agent's name over its message when it is the one answered (#5083). */ teamAgent?:string,placeholder:string,label?:string,send:(text:string,sendKey:string,files:File[],after:string,links:string[],chats:LinkedChat[],saidByChat?:boolean,carries?:readonly BoardCarried[])=>Promise<Sent>,stop?:{label:string,run:()=>Promise<string|null>},steer?:{label:string,name:string,run:(text:string,files:File[],carries:readonly BoardCarried[])=>Promise<string|null>},sendLabel?:string,editing?:BoxEditing,focus?:boolean,attach?:boolean,anyFile?:boolean,links?:boolean,agent?:string,voice?:DictationTarget,to?:string|null,drawn?:boolean,shortcuts?:boolean,history?:readonly string[],draft?:string,slash?:SlashSource,references?:ReferenceSource,mention?:MentionStart,linkChats?:string,/** The chat whose messages carry the board beside it, and Tasks and nodes of it (#5173). */ carry?:CarryChat,escStops?:boolean,ref?:Ref<MessageBoxHandle>}) {
 const {t,locale}=useI18n(); const [text,setText]=useState(''); const [files,setFiles]=useState<File[]>([]); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
 // #1494: the links attached, the tile whose preview is open, the "+" menu's link field, files dragged over the
 // Conversation, and the line that names files left out (with "Add a link to it instead" for one too large).
 const [links,setLinks]=useState<string[]>([]); const [opened,setOpened]=useState<string|null>(null); const [linkField,setLinkField]=useState(false);
 const [dragging,setDragging]=useState(false); const [leftOut,setLeftOut]=useState<{text:string,link:boolean}|null>(null);
 const attachAny=attach&&anyFile;
 const citing=useCites(); const {cites}=citing;
 const answering=useAnswer(teamAgent!==undefined); const {to:replyTo}=answering;
 const mentioning=useMentions(text,members); const {people}=mentioning;
 // The rule a message's files are checked by, and the line a refusal reads: any file on the socket, images on a Run.
 const filesProblem=(carried:readonly File[],said:string)=>attachAny?turnFilesProblem([...carried],said):conversationFilesProblem([...carried],said);
 const refusalLine=(problem:'type'|'count'|'size'|'empty'|'request')=>attachAny&&problem!=='type'?turnFileRefusal(problem):fileRefusal(problem);
 // The Agent being written to listens while the field holds words (#700, lib/live-runs): the chat's own Agent (`to`).
 // An empty field, or a sent one, stops it.
 useReportTyping(!text.trim()||!to?[]:[to]);
 const callable=useCallableAgents();
 const place=useComposerPlace();
 const commands=commandList({administrator:!!place?.owner});
 // The Agent the words call (#3238), read as the send reads them (lib/composer-mentions.mjs: mentionedAgent), so a new
 // chat can name it in its head line and its box before Send. The words a send takes are reported itself, since an early
 // Enter sends words the box no longer holds.
 const called=mention?.called;
 // The suggestion list's token, entries and marked entry (#154); the field keeps the keyboard and points at the entry.
 const [list,setList]=useState<SuggestionList|null>(null); const [listId]=useState(()=>`mention-${newId()}`); const [plusOpen,setPlusOpen]=useState(false);
 // #1490: the list "/" read last (each opening reads it again), the Skill chosen as a chip, and the command refused.
 const [slashList,setSlashList]=useState<SlashList|null>(null); const slashRead=useRef(false); const [slashReads]=useState(readOrder);
 const [chips,setChips]=useState<string[]>([]); const [blocked,setBlocked]=useState<{name:string,line:string}|null>(null);
 // A command or a Skill runs on the chat's own Agent, so an "@" in its words calls no other (#4828).
 const reportCall=useCallback((words:string)=>{ if(!called) return; const id=isListed(slashList,words.trim().split(/\s/)[0])?null:mentionedAgent(words,callable); called(id?callable.find(agent=>agent.id===id)??null:null); },[called,callable,slashList]);
 useEffect(()=>{ reportCall(chips[0]?`${chips[0]} ${text}`:text); },[text,chips,reportCall]);
 // Another Agent picked in a new chat (#4828) has a list of its own: the one before is let go, a read of it on its way
 // included, and a Skill chosen from it stays only if the picked Agent has it.
 const listedFor=useRef(slash);
 useEffect(()=>{
  if(listedFor.current===slash) return;
  listedFor.current=slash; slashReads.fence(); slashRead.current=false; setSlashList(null); setList(null);
  if(!slash||!chips.length) return;
  slashReads.ask(()=>slash.read(),fresh=>{ if(!fresh) return; setSlashList(fresh); setChips(kept=>kept.filter(chip=>isListed(fresh,chip))); });
 },[slash,chips,slashReads]);
 // #1509: the arguments asked for last (each change asks again, a moment after the last key, and only the latest answer
 // is drawn), and the "?" quick help closed while the "?" stays in the box.
 const argumentReads=useRef(0); const argumentTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 // The read of arguments on its way, by its number: Esc then drops it, as it closes the list it would open.
 const argumentAsking=useRef<number|null>(null);
 useEffect(()=>()=>clearTimeout(argumentTimer.current),[]);
 const [helpShut,setHelpShut]=useState(false);
 // #1501: the references picked from "@", in the order picked, and the folder "@" read last with what it holds; a folder
 // is read once each time "@" opens on it. They are sent after a Skill's chip and before the words.
 const [references,setReferences]=useState<Reference[]>([]);
 const [referenceList,setReferenceList]=useState<{folder:string,list:ReferenceList}|null>(null); const referenceRead=useRef<string|null>(null); const [referenceReads]=useState(readOrder);
 const referencesSent=references.map(reference=>referenceText(reference.kind,reference.value)).join(' ');
 // The words as they are sent, and kept as a draft: the picked Skill first, then the picked references, then the words
 // (#1490, #1501). A command typed in the box stays first too, so it still runs as one: the references go into its words.
 const withPicked=(words:string)=>{
  const chip=chips[0];
  if(!chip&&!referencesSent) return words;
  const typed=!chip?/^(\/\S+)\s*([\s\S]*)$/.exec(words.trim()):null;
  return (typed?[typed[1],referencesSent,typed[2]]:[chip,referencesSent,words.trim()]).filter(Boolean).join(' ');
 };
 // The whole message, its cites after the words (#5034) and the message it answers after them (#5083) and the Members it mentions (#5084): what is sent, kept, measured against the limit and keyed.
 const withAll=(words:string)=>answering.carry(citing.carry(withPicked(words)),mentioning.carried(words));
 const usesOf=()=>place?.person?commandUses(place.person):{};
 // Text typed into the server-drawn box before this code arrived is the person's own: it is kept, and Send sends it.
 const field=useRef<HTMLTextAreaElement>(null);
 const box=useRef<HTMLDivElement>(null);
 // #1505: the Conversations linked in the message, in a private Conversation's box (`linkChats` names the one it is in).
 const linkAdded=useRef(()=>{});
 const linking=useChatLinks({on:attachAny&&!!linkChats,conversation:linkChats??null,box,busy,added:useCallback(()=>linkAdded.current(),[])});
 // #5173: the board open beside the chat, and the Tasks and nodes put into the message.
 const carrying=useCarried({chat:carry,box,busy,added:useCallback(()=>linkAdded.current(),[])}); const {things}=carrying;
 // The reference's one picker (#file-input): opened from the menu, it appends to what is already chosen.
 const picker=useRef<HTMLInputElement>(null);
 // A refused command stays refused while the message still starts with it; a command (or a Skill) with an attachment is
 // not sent at all (design-reference-conversation: the line inside the box).
 const leading=(chips[0]??text.trim().split(/\s/)[0])||'';
 // The refused token is kept as it was typed: an alias or another letter case stays refused too.
 const stillBlocked=!!blocked&&leading.toLowerCase()===blocked.name.toLowerCase();
 const clashes=(list:SlashList|null,name:string)=>!!slash&&isListed(list,name);
 const clash=(files.length>0||links.length>0||linking.chats.length>0||cites.length>0||things.length>0||!!replyTo||people.length>0)&&clashes(slashList,leading);
 // A command that writes no message carries no board, so the box then says nothing of one. A Skill's words are a message.
 const boardless=clashes(slashList,leading)&&!slashList?.skills.some(entry=>entry.name===leading)&&!writesMessage(leading,chips[0]?text:text.trim().slice(leading.length))&&leading!=='/steer';
 const carriesNow=()=>boardless||editing?[]:carrying.now();
 // Words past the limit as they would be sent (#1585, lib/message-length.mjs): the line under the box names the limit,
 // Send is off and the words stay, as for files. A box that takes any file says to attach them as one.
 const tooLong=messageTooLong(withAll(text));
 const tooLongLine=attachAny?'conversationTooLongFile':'conversationTooLong';
 const canSend=(!!text.trim()||files.length>0||links.length>0||chips.length>0||references.length>0||linking.chats.length>0||things.length>0||cites.length>0)&&!stillBlocked&&!clash&&!tooLong;
 const sendButton=useRef<HTMLButtonElement>(null); const flights=useSendFlights(); const flying=useRef(false);
 // An Enter pressed before then (#1417, lib/early-enter) is the person's too: the words typed until it are sent now, once,
 // and those typed after it stay in the box as the next message's start. The box is marked as taken first, so from
 // here its Enter is this code's alone.
 useLayoutEffect(()=>{ field.current?.setAttribute(earlyEnterTaken,''); },[]);
 // The kept draft (#1478) of this person in this place. `keeping` turns on once what was kept has been read, so the
 // box's first, empty draw never writes over it. `restored` is the line at the box's top, `lost` the attachments that did
 // not come back; `cleared`, Undo's "Draft cleared". `restoring` counts the reads of kept files, so an Undo pressed
 // before one lands leaves its files out.
 const keepPerson=draft&&place?.person?place.person:null; const keepPlace=keepPerson?draft??null:null;
 // `keeping` covers the words and the names, from the moment they are restored; `keepingFiles` the files themselves, once
 // they are read back, so a read still on its way never meets an emptier write. Until it lands, the names still being
 // read are kept with the words (`pendingNames`), so an edit made meanwhile keeps them (Codex on #1575).
 const [keeping,setKeeping]=useState(false); const [keepingFiles,setKeepingFiles]=useState(false);
 const pendingNames=useRef<string[]>([]);
 // `after`: what stays in the box once the message has gone, the words typed after an early Enter (#1417). A refused
 // message holds them aside, and the kept draft keeps them so (Codex on #1575).
 const heldAfter=useRef('');
 // The words a command put in the box set aside (`start`), named at the box's top while they wait.
 const starting=useRef(''); const [started,setStarted]=useState(0); const [aside,setAside]=useState('');
 // A refused send's text, files and key (#877). The key is chosen as a message goes: the same message as the refused one
 // (sent again as it was, or brought back by an undo, a redo, a word typed and taken back, a file added and taken off)
 // goes with that key, so Try again replays the Run the Engine may have started rather than a second one. Any other
 // message is a new one, with a key of its own.
 const refused=useRef<{text:string,files:readonly File[],links?:readonly string[],chats?:readonly string[],carries?:string,key:string}|null>(null);
 const keyFor=(said:string,carried:readonly File[],linked:readonly string[]=links,chatIds:readonly string[]=linking.chats.map(chat=>chat.id),put=carriesNow())=>{
  const was=refused.current;
  return was&&was.text===said&&was.files.length===carried.length&&was.files.every((file,at)=>file===carried[at])&&(was.links??[]).join('\n')===linked.join('\n')&&(was.chats??[]).join('\n')===chatIds.join('\n')&&(was.carries??'')===keysOf(put)?was.key:newId();
 };
 // The refused message's key while the box holds that message: the kept draft keeps it, so the message sent again from
 // it after a reload or in another tab replays its Run too (Codex on #1575); any other message keeps none.
 const refusedKey=(said:string,carried:readonly File[])=>{ const was=refused.current; return was&&keyFor(said,carried)===was.key?was.key:undefined; };
 const [restored,setRestored]=useState(false); const [maybeSent,setMaybeSent]=useState(false); const [lost,setLost]=useState<string[]>([]); const [cleared,setCleared]=useState(false);
 const restoring=useRef(0);
 // While the kept files are being read the draft is not whole yet, so it is not sent (Codex on #1575): a send then
 // would go without them, and they would come back after it as a new draft. Send shows it is not yet available
 // (CodeRabbit on #1575); the ref stops an Enter pressed before that draw.
 const reading=useRef(false); const [readingFiles,setReadingFiles]=useState(false);
 // Steer (#1499; design-reference-conversation: .composer__steer): while a Turn runs and the box holds words, they can go
 // into that Turn, read by the Agent after its current Step, with the images and files beside them (#5168). A link, a reference or
 // a Skill goes as a message.
 const steerable=!!steer&&!!text.trim()&&!tooLong&&!links.length&&!linking.chats.length&&!chips.length&&!references.length&&!cites.length&&!things.length&&!replyTo&&!stillBlocked&&!readingFiles;
 // "?" alone in the box opens the quick help (#1509, A40), in a private Conversation, whose commands it lists as "/" does
 // (read again each time it opens) and whose "@" it explains (a Team chat's box, #4476, and a new chat's, #4828, have "/" and no "@" list). Closed, it stays closed while the "?" stays; any other words let it open again.
 const helping=!!slash&&!!referenceSource&&(text==='?'||text==='؟')&&!helpShut&&!busy&&!editing;
 const [helpText,setHelpText]=useState(text);
 if(helpText!==text) { setHelpText(text); setHelpShut(false); }
 useEffect(()=>{
  if(!helping||!slash) return;
  return slashReads.ask(()=>slash.read(),setSlashList);
 },[helping]); // eslint-disable-line react-hooks/exhaustive-deps -- read once each time it opens
 // `typed`: words written before this code arrived (#5205). They follow what was kept, on a line of their own, and Undo leaves them.
 const typedFirst=useRef('');
 function restore(typed='') {
  const kept=keepPerson&&keepPlace?readDraft(keepPerson,keepPlace):null;
  if(!keepPerson||!keepPlace||!kept) { setText(current=>current||typed); setKeeping(true); setKeepingFiles(true); return; }
  // Its send key comes back with it, so a refused message sent again unchanged replays its Run; any change makes a new one.
  typedFirst.current=typed; putSaid(kept.text&&typed?`${kept.text}\n${typed}`:kept.text||typed); setLinks(kept.links??[]); if(linkChats) linking.set(kept.chats??[]); if(carry) carrying.set(kept.carries??[]); refused.current=kept.key?{text:kept.text,files:[],links:kept.links??[],chats:(kept.chats??[]).map(chat=>chat.id),carries:keysOf(kept.carries??[]),key:kept.key}:null; heldAfter.current=kept.after??''; if(kept.after&&!kept.key) setAside(kept.after); setRestored(true); setMaybeSent(kept.sent===true); setKeeping(true);
  if(!kept.files.length) { setKeepingFiles(true); return; }
  const read=++restoring.current; reading.current=true; setReadingFiles(true); pendingNames.current=kept.files;
  void readDraftFiles(keepPerson,keepPlace).then(found=>{
   if(read===restoring.current) {
    reading.current=false; setReadingFiles(false); pendingNames.current=[];
    // Each name finds its own file, in the order they were added; a name with none could not be restored.
    // The lost line shows even when the person typed before the files were read, and goes at their next change.
    const left=[...found]; const back:File[]=[]; const missing:string[]=[];
    for(const name of kept.files) { const at=left.findIndex(file=>file.name===name); if(at<0) missing.push(name); else back.push(...left.splice(at,1)); }
    // With an attachment missing, what is sent is not what was sent before: it goes with a new key.
    setFiles(current=>[...back,...current]); setLost(missing);
    // Only a draft kept with its key comes back as the refused message; one never sent has none, and gets its own as it goes.
    if(kept.key&&refused.current?.key===kept.key) refused.current=missing.length?null:{text:kept.text,files:back,links:kept.links??[],chats:(kept.chats??[]).map(chat=>chat.id),carries:keysOf(kept.carries??[]),key:kept.key};
   }
   setKeepingFiles(true);
  });
 }
 // A message on its way is no longer a draft: a box that holds it while it is sent keeps nothing of it, so opening the
 // place again mid-send brings back no words already sent; a refused send puts it back in the box, and so in the draft.
 // The page closed or reloaded mid-send is another matter (`going`, #4176).
 // The names of attachments that did not come back stay kept while their line shows, so leaving and coming back
 // untouched still names them (CodeRabbit on #1575); the person's next change lets them go with the line.
 const sending=busy&&!drawn; const editingQueued=!!editing;
 // A Skill picked as a chip is kept with the words as the message would send it, "/skill words" (#1490): it comes back
 // as text, which runs the same Skill when sent.
 // While a queued message is in the box (#1500, `editing`) the kept draft stays the person's own unsent words, set aside
 // until it is saved or left: a reload meanwhile brings those back, never the queued message.
 // A send's end (`busy`) keeps it again: a message sent before the transcript was drawn stays in the box while it goes,
 // and the transcript drawn meanwhile ends `sending` with the box unchanged, so its refusal, which sets the refused
 // message's key and nothing the box shows, is kept with that key all the same (#3028).
 useEffect(()=>{ if(keeping&&keepPerson&&keepPlace&&!editingQueued&&keepDraft(keepPerson,keepPlace,sending?'':withAll(text),sending?[]:[...files.map(file=>file.name),...pendingNames.current,...lost],sending?undefined:refusedKey(withAll(text),files),sending?undefined:heldAfter.current||undefined,sending?[]:links,sending?[]:linking.chats,undefined,sending?[]:refusedKey(withAll(text),files)?carriesNow():things)) wordsKept(field.current); },[keeping,keepPerson,keepPlace,text,files,links,linking.chats,things,carrying.board,cites,replyTo,people,sending,busy,lost,chips,referencesSent,editingQueued]); // eslint-disable-line react-hooks/exhaustive-deps -- refusedKey reads the refused message, set with the text it goes with or as the send ends
 // The files of a message on its way stay on the shelf until it is answered: a page closed meanwhile still has them.
 useEffect(()=>{ if(keepingFiles&&keepPerson&&keepPlace&&!editingQueued&&!busy) void keepDraftFiles(keepPerson,keepPlace,files); },[keepingFiles,keepPerson,keepPlace,files,busy,editingQueued]);
 // The message on its way (#4176): a page closed or reloaded before its answer cuts the request off, and the message, its
 // files above all, may never have reached the server. As the page goes it is kept with its send key, and comes back in the
 // box, which says it may have gone; sent again unchanged, the key answers the Turn it started. Files still going out
 // ask the person first, as the browser asks of a form half sent.
 // A browser cuts the request off before it says the page goes, so the message is let go here only once the box has been drawn
 // with its answer, a refused one back in it.
 const going=useRef<Omit<KeptDraft,'sent'|'from'>|null>(null);
 // An edit of a queued message is kept nowhere until it is saved: the page does not load itself over it.
 useKeepsPage(editingQueued);
 useEffect(()=>{ if(!busy) going.current=null; },[busy]);
 useEffect(()=>{
  if(!keepPerson||!keepPlace) return;
  const left=()=>{ if(going.current&&draftOwnedBy(keepPerson)) keepSending(keepPerson,keepPlace,going.current); };
  const leaving=(event:BeforeUnloadEvent)=>{ if(going.current?.files.length) event.preventDefault(); };
  window.addEventListener('pagehide',left); window.addEventListener('beforeunload',leaving);
  return ()=>{ window.removeEventListener('pagehide',left); window.removeEventListener('beforeunload',leaving); };
 },[keepPerson,keepPlace]);
 useEffect(()=>{ if(!cleared) return; const timer=setTimeout(()=>setCleared(false),5000); return ()=>clearTimeout(timer); },[cleared]);
 // The person's next change to the box takes the lines away: Undo is offered only while the draft is as it came back.
 const touched=()=>{ setRestored(false); setMaybeSent(false); setLost([]); setCleared(false); setLeftOut(null); };
 // Linked from a row's menu in the phone's list sheet, which still covers the page as this runs: the frame gives the field
 // the focus once the sheet has closed (lib/composer-focus).
 linkAdded.current=()=>{ touched(); if(field.current?.closest('[inert]')) askComposerFocus(location.pathname+location.search); else field.current?.focus(); };
 // design-reference-conversation: undoDraft. The box empties, words and attachments, and nothing else changes.
 function undoDraft() {
  restoring.current++; reading.current=false; setReadingFiles(false); pendingNames.current=[]; heldAfter.current=''; setAside(''); refused.current=null; setText(typedFirst.current); typedFirst.current=''; setFiles([]); setLinks([]); citing.clear(); answering.clear(); linking.clear(); carrying.clear(); setOpened(null); setRestored(false); setMaybeSent(false); setLost([]); setCleared(true); setError(''); field.current?.focus();
 }
 // A send refused after its box was left (another chat opened mid-send) has no box to put it back in, and so no effect to
 // keep it (Codex on #1575): it is kept here, unless the place already holds a newer draft than the words left behind.
 const shown=useRef(true);
 useEffect(()=>{ shown.current=true; return ()=>{ shown.current=false; }; },[]);
 function keepRefused(said:string,carried:readonly File[],rest:string,sentWith:string,linked:readonly string[],chats:readonly LinkedChat[],carries:readonly BoardCarried[]) {
  // The browser's drafts now someone else's (another person signed in meanwhile) are theirs: nothing is written over them.
  if(shown.current||!keepPerson||!keepPlace||!draftOwnedBy(keepPerson)) return;
  const now=readDraft(keepPerson,keepPlace);
  if(now&&(now.text!==rest||now.files.length||now.links?.length||now.chats?.length||now.carries?.length)) return;
  // The message keeps its key; words typed after an early Enter wait aside for after it, as in the open box.
  keepDraft(keepPerson,keepPlace,said,carried.map(file=>file.name),sentWith,rest||undefined,[...linked],[...chats],undefined,carries);
  void keepDraftFiles(keepPerson,keepPlace,carried);
 }
 const taken=useRef(false);
 useEffect(()=>{
  const box=field.current; if(!box||taken.current) return; taken.current=true;
  const typed=box.value; const early=box.getAttribute(earlyEnterKept); box.removeAttribute(earlyEnterKept);
  if(keepPerson&&keepPlace) claimDrafts(keepPerson);
  // What was kept comes back, before the words typed until this code arrived (#5205). An Enter pressed over it sends nothing:
  // the person had not seen it, and a send of their new words alone would have lost it.
  if(early===null||keepPerson&&keepPlace&&readDraft(keepPerson,keepPlace)) { restore(typed); return; }
  setKeeping(true); setKeepingFiles(true);
  // Words changed after the Enter leave it nothing to send: the box keeps what it now holds, and sends it on the next press.
  if(!typed.startsWith(early)) { setText(current=>current||typed); return; }
  void submit(early,[],typed.slice(early.length),[]);
 },[]); // eslint-disable-line react-hooks/exhaustive-deps -- the box is taken once, as its code arrives
 const caret=useRef<number|null>(null); const caretEnd=useRef<number|null>(null); const focusing=useRef(true);
 // The box's own undo (#1468), the caret as it was before the browser's last edit, and where Up has walked to.
 const [undo]=useState(()=>undoHistory()); const selected=useRef(0); const walk=useRef(notWalking);
 // Counts the sends: a shortcode still waiting on the table when one starts is left as it was typed, so a refused send
 // keeps the text and the key it was sent with.
 const sends=useRef(0);
 // The shortcodes completed while the emoji table loads, each with the text it was typed in and the send it came before.
 const waiting=useRef<{value:string,found:{start:number,end:number,code:string},sent:number}[]>([]);
 // Every text the box takes other than the person's own typing is one step of its undo, the caret put at `at`.
 function put(next:string,at:number,focus=true) {
  undo.record({text,caret:field.current?.selectionStart??text.length,references,people:mentioning.kept});
  mentioning.edited(next,at); show(next,at,focus); walk.current=notWalking;
 }
 // The box shows `next` with the caret at `at` (or the text from `at` to `end` selected), as an edit, an undo or a redo
 // leaves it. A shortcode turned after the person has moved to another field (`focus` false) leaves the focus where they put it.
 function show(next:string,at:number,focus=true,end=at) { caret.current=at; caretEnd.current=end; focusing.current=focus; setText(next); setList(null); touched(); }
 const insertLater=useRef<string[]>([]); const filesLater=useRef<File[]>([]);
 // Cited while a message was on its way: held for the box to be free. The same words cited again open the tile they have.
 const citeLater=useRef<Omit<Cite,'comment'>[]>([]);
 function addCite(cite:Omit<Cite,'comment'>) {
  if(busy) { citeLater.current=[...citeLater.current,cite]; return; }
  touched(); setOpened(`q:${citing.add(cite)}`);
 }
 // The same for the message answered: the last one pressed is the one.
 const answerLater=useRef<Answered|null>(null);
 function answerTo(to:Answered) {
  if(busy) { answerLater.current=to; return; }
  touched(); answering.set(to); field.current?.focus();
 }
 const sayNow=useRef((sentence:string)=>void sentence); const editingNow=useRef(editing); editingNow.current=editing;
 // A message the chat itself sends for the person, after a press of theirs (#4561): what they are writing stays in the box,
 // a queued message open for editing included (#4650). One that could not go is left in an empty box, to send again.
 sayNow.current=sentence=>{
  void Promise.resolve(send(sentence,newId(),[],'',[],[],true)).then(sent=>{ if(failureOf(sent)&&!editingNow.current&&!field.current?.value.trim()) put(sentence,sentence.length); });
 };
 // Words dictated here that come after the box was closed join its kept draft, or the box if it is open again.
 const openKey=keepPerson&&keepPlace?`${keepPerson} ${keepPlace}`:''; const putLate=useRef((words:string)=>void words);
 putLate.current=words=>{ if(busy) insertLater.current=[...insertLater.current,words]; else { const next=text.trim()?`${text.trimEnd()}\n${words}`:words; put(next,next.length,false); } };
 useEffect(()=>{
  if(!openKey) return;
  const late=(words:string)=>putLate.current(words); openBoxes.set(openKey,late);
  return ()=>{ if(openBoxes.get(openKey)===late) openBoxes.delete(openKey); };
 },[openKey]);
 function spokenAfterLeaving(words:string) {
  if(!keepPerson||!keepPlace||!draftOwnedBy(keepPerson)) return;
  const open=openBoxes.get(openKey); if(open) { open(words); return; }
  const kept=readDraft(keepPerson,keepPlace);
  // A refused message's own key stays with its words alone: the spoken ones wait aside for after it.
  if(kept?.key) keepDraft(keepPerson,keepPlace,kept.text,kept.files,kept.key,[kept.after,words].filter(Boolean).join('\n'),kept.links,kept.chats,undefined,kept.carries);
  else { const next=answering.change(kept?.text??'',was=>{ const {words:held,cites:carried}=citesOf(was); return withCites(held.trim()?`${held.trimEnd()}\n${words}`:words,carried); }); keepDraft(keepPerson,keepPlace,next,kept?.files??[],undefined,kept?.after,kept?.links,kept?.chats,undefined,kept?.carries); }
 }
 useImperativeHandle(ref,()=>({cite:addCite,answer:answerTo,insert(sentence,later=false,given=[]) {
  if(busy) { if(later) { insertLater.current=[...insertLater.current,sentence]; filesLater.current=[...filesLater.current,...given]; } return; }
  if(given.length) setFiles(now=>[...now,...given]);
  const next=text.trim()?`${text.trimEnd()}\n${sentence}`:sentence;
  put(next,next.length);
 },fill(sentence) {
  if(busy) return;
  // The same text draws nothing new, so the caret is put at its end here.
  if(sentence===text) { const box=field.current; box?.focus(); box?.setSelectionRange(sentence.length,sentence.length); return; }
  put(sentence,sentence.length);
 },start(command) { starting.current=command; setStarted(count=>count+1); },read:()=>text,took:()=>{ going.current=null; },say:sentence=>sayNow.current(sentence)}),[busy,text,cites]); // eslint-disable-line react-hooks/exhaustive-deps -- put reads the same text
 // A command waits for the box's own unsent message to be back in it, so it never takes its place. Words given back to the
 // person meanwhile wait aside with it.
 useEffect(()=>{
  if(!busy) { const cited=citeLater.current; citeLater.current=[]; cited.forEach(addCite); const to=answerLater.current; answerLater.current=null; if(to) answerTo(to); }
  const words=insertLater.current.join('\n'); const command=starting.current;
  if(busy||!words&&!command) return;
  insertLater.current=[]; starting.current='';
  if(filesLater.current.length) { const given=filesLater.current; filesLater.current=[]; setFiles(now=>[...now,...given]); }
  if(command) {
   const held=[text.trim()&&text!==command?text:'',words,heldAfter.current].filter(Boolean).join('\n');
   if(held) { heldAfter.current=held; refused.current=null; setAside(held); }
   put(command,command.length); return;
  }
  // Added to the box's latest words (#1847), so an insert that landed after this render is kept too.
  undo.record({text,caret:field.current?.selectionStart??text.length,references,people:mentioning.kept});
  setText(now=>{ const next=now.trim()?`${now.trimEnd()}\n${words}`:words; caret.current=next.length; caretEnd.current=next.length; return next; });
  focusing.current=true; setList(null); touched(); walk.current=notWalking;
 },[busy,started]); // eslint-disable-line react-hooks/exhaustive-deps -- once the box is free
 // A chip taken off (its cross, or Backspace at the start of the box) is one step of the undo, the words left as they are.
 function dropReference(reference:Reference) {
  undo.record({text,caret:field.current?.selectionStart??text.length,references,people:mentioning.kept});
  setReferences(current=>current.filter(each=>each!==reference));
 }
 function travel(way:'undo'|'redo') {
  // A recording's out-of-sight field undoes nothing, from a key or the browser's own menu (#3985).
  if(busy||dictation.recording) return;
  const current={text,caret:field.current?.selectionStart??text.length,references,people:mentioning.kept};
  const next=way==='undo'?undo.undo(current):undo.redo(current); if(!next) return;
  // The chips picked with "@" come back with the text they went with.
  if(next.references) setReferences(next.references as Reference[]);
  if(next.people) mentioning.back(next.text,next.people as readonly Picked[]);
  show(next.text,next.caret); walk.current=notWalking;
 }
 // Undo and Redo from the browser's own menu reach the box's undo too, never the browser's.
 const travelled=useRef(travel); useEffect(()=>{ travelled.current=travel; });
 useEffect(()=>{
  const box=field.current; if(!box) return;
  const heard=(event:InputEvent)=>{ if(event.inputType!=='historyUndo'&&event.inputType!=='historyRedo') return; event.preventDefault(); travelled.current(event.inputType==='historyUndo'?'undo':'redo'); };
  box.addEventListener('beforeinput',heard); return ()=>box.removeEventListener('beforeinput',heard);
 },[]);
 // The person's own typing: a burst of it is one undo step, a paste or a drop is a step of its own. A colon typed loads
 // the emoji table, and one that closes a known shortcode turns it into its emoji, as its own step.
 function typed(event:ChangeEvent<HTMLTextAreaElement>) {
  // While it records the field stays focused under the waveform, so a phone's keyboard stays open (#3985): what is typed
  // there meanwhile is not kept, as the field is not seen.
  if(dictation.recording) return;
  const value=event.target.value; const at=event.target.selectionStart??value.length; const input=event.nativeEvent as InputEvent;
  undo.record({text,caret:selected.current,references,people:mentioning.kept},{typed:!puttingIn.current&&typing.test(input.inputType??'')});
  walk.current=notWalking;
  mentioning.edited(value,event.target.selectionEnd??at); setText(value); touched(); updateList(value,at);
  if(input.inputType==='insertText'&&input.data?.includes(':')) void turnShortcode(value,at);
 }
 async function turnShortcode(value:string,at:number) {
  const found=completedShortcode(value,at); if(!found) return;
  waiting.current.push({value,found,sent:sends.current});
  turnWaiting(loadedEmojiTable()??await loadEmojiTable());
 }
 // The shortcodes waiting on the table turn together, the last first so each one's place holds. While the table loaded
 // the person may have typed on after one: it still turns, and what came after it stays. A change before or inside it,
 // or a send since, leaves it as typed.
 function turnWaiting(table:Map<string,string>) {
  const list=waiting.current; waiting.current=[];
  const now=field.current?.value??''; let next=now;
  // Both ends of what the person has selected since keep their place in the text, so a word they selected stays selected.
  let from=field.current?.selectionStart??now.length; let to=field.current?.selectionEnd??from;
  // A shortcode completed twice (its colon taken back and typed again) waits twice: it turns once.
  let turned=Infinity;
  for(const {value,found,sent} of [...list].sort((one,other)=>other.found.start-one.found.start)) {
   const emoji=table.get(found.code);
   if(!emoji||sent!==sends.current||found.end>turned||now.slice(0,found.end)!==value.slice(0,found.end)) continue;
   turned=found.start;
   next=next.slice(0,found.start)+emoji+next.slice(found.end);
   const kept=(at:number)=>at>=found.end?at-(found.end-found.start-emoji.length):at>found.start?found.start+emoji.length:at;
   from=kept(from); to=kept(to);
  }
  if(next===now) return;
  undo.record({text:now,caret:field.current?.selectionStart??now.length});
  show(next,from,document.activeElement===field.current,to);
 }
 // Up in an empty box, or while walking, takes the next older sent message; Down the next newer, then what the box held.
 function recall(older:boolean) {
  const {at,held}=walk.current; const list=at<0?history??[]:walk.current.list;
  const next=older?at+1:at-1;
  if(next>=list.length) return;
  const shown=next<0?held:list[next];
  if(shown!==text) put(shown,shown.length);
  walk.current=next<0?notWalking:{at:next,held:at<0?text:held,list};
 }
 // Whether Up or Down walks `history` rather than moving the caret: Up in an empty box starts, and either goes on while walking.
 const walks=(up:boolean)=>walk.current.at>=0||(up&&!text.trim()&&!!history?.length);
 // design-reference: insertAtCaret. While a message is on its way the box keeps it, so nothing is put in.
 function insertAtCaret(insert:string, suggest=false, focus=true) {
  const box=field.current; if(!box) return;
  if(busy) { if(focus) box.focus(); return; }
  const at=box.selectionStart??text.length; const before=text.slice(0,at);
  const added=(before&&!/\s$/.test(before)?' ':'')+insert;
  const next=before+added+text.slice(at);
  put(next,at+added.length,focus);
  if(suggest) updateList(next,at+added.length);
 }
 // design-reference: updatePop. The list follows the token under the caret; a space after it or a query nothing matches
 // closes it, and opening it closes the "+" menu.
 // `kept`: a list drawn again under the person's hand keeps the entry they marked (#5068).
 function updateList(value:string,at:number,known=slashList,knownReferences=referenceList,kept=false) {
  const plain=tokenAtCaret(value,at);
  // In a private Conversation "@" references (#1501): its token may hold a folder's path or an address.
  const atReference=referenceSource&&plain?.type!=='/'?referenceAtCaret(value,at):null;
  const token=atReference??plain;
  if(!token||token.type!=='/') slashRead.current=false;
  if(token?.type!=='@') mentioning.closed();
  if(!atReference) referenceRead.current=null;
  argumentReads.current++; clearTimeout(argumentTimer.current);
  if(!token) {
   const asking=askArguments(value,at,known);
   // While the next answer is on its way, the arguments shown are only those the words typed since still begin.
   setList(current=>{
    if(!asking||!current?.after||at<current.token.start||!value.slice(0,at).startsWith(current.after)) return null;
    const q=value.slice(current.token.start,at);
    const items=/\s/.test(q)?[]:current.items.filter(item=>item.argument?.text.toLowerCase().startsWith(q.toLowerCase()));
    return items.length?{...current,token:{...current.token,q,end:at},index:0,items}:null;
   });
   return;
  }
  if(atReference) {
   const folder=referenceFolder(atReference.q);
   if(folder!==null&&referenceRead.current!==folder) {
    // Another folder is a new question: the one before is not drawn under it.
    referenceRead.current=folder; referenceReads.fence();
    if(referenceSource) referenceReads.ask(()=>referenceSource.read(folder),fresh=>{
     setReferenceList({folder,list:fresh});
     const box=field.current; if(box&&referenceRead.current===folder) updateList(box.value,box.selectionStart??box.value.length,known,{folder,list:fresh});
    });
   }
   const shown=new Set(references.map(reference=>`${reference.kind}:${reference.value}`));
   const items=[...referenceSuggestions(atReference.q,knownReferences).filter(item=>!shown.has(`${item.reference?.kind}:${item.reference?.value}`)),
    ...(atReference.q.includes('/')?[]:mentionSuggestions(callable,commands,{type:'@',q:atReference.q.toLowerCase()}))];
   if(!items.length) { setList(null); return; }
   setPlusOpen(false); setList({token:atReference,items,index:0});
   return;
  }
  // "/" in a private Conversation (#1490): its list is read again each time it opens, and drawn again as it lands.
  if(token.type==='/'&&slash&&!slashRead.current) {
   slashRead.current=true;
   slashReads.ask(()=>slash.read(),fresh=>{
    setSlashList(fresh);
    const box=field.current; if(box&&slashRead.current) updateList(box.value,box.selectionStart??box.value.length,fresh);
   });
  }
  const engine=token.type==='/'&&slash&&known?{list:known,atStart:!value.slice(0,token.start).trim()&&!chips.length,uses:usesOf()}:undefined;
  // A Team chat's "@" lists the Members first (#5084), drawn again as they land.
  const offered=token.type==='@'?mentioning.offered(token.q,()=>{ const box=field.current; if(box) updateList(box.value,box.selectionStart??box.value.length,known,knownReferences,true); }):[];
  const items:Suggestion[]=[...offered.map(member=>({kind:'members' as const,insert:`@${member.name} `,member})),...mentionSuggestions(callable,commands,token,engine)];
  // A new chat's "@" that names no Agent says so instead of emptying (#3238), and a word a ready-made role answers to
  // offers that role's card. A Conversation's "@" also reads files and tools, so it still closes when nothing matches,
  // as does a "/" the Engine reads none of.
  const typed=token.type==='@'?value.slice(token.start+1,token.end):'';
  const absent=!!mention&&token.type==='@'&&typed!=='';
  const ready=absent&&!items.length?named(mention.ready??[],typed,(role,words)=>startsWords(`${role.name} ${role.words??''}`,words))[0]:undefined;
  if(!items.length&&!ready&&!absent&&!engine) { setList(null); return; }
  setPlusOpen(false);
  setList(current=>{
   // The first of an "@" list is marked by nobody: the Members, who land after the Agents, come before them (#5084).
   const marked=kept&&(token.type!=='@'||current?.index)?current?.items[current.index]:undefined;
   return {token,items:ready?[{kind:'ready',insert:'',ready:{id:ready.id,name:ready.name}}]:items,index:marked?Math.max(0,items.findIndex(item=>item.insert===marked.insert&&item.kind===marked.kind&&item.member?.person===marked.member?.person)):0,...absent&&!items.length?{none:typed}:{}};
  });
 }
 // While "/" is open its list is drawn again once the Engine says a Skill or a command was added, changed or went (#5068): the
 // Engine may answer the first opening with the catalogue it had before a Skill just added.
 const drawSlash=useRef<(fresh:SlashList)=>void>(()=>{});
 useEffect(()=>{ drawSlash.current=fresh=>{ setSlashList(fresh); const box=field.current; if(box) updateList(box.value,box.selectionStart??box.value.length,fresh,referenceList,true); }; });
 const slashOpen=list?.token.type==='/'; const slashVersion=slashList?.version;
 useEffect(()=>{
  if(!slashOpen||!slashVersion||!slash?.changed) return;
  const {changed}=slash;
  return slashReads.ask(signal=>changed(slashVersion,signal),fresh=>drawSlash.current(fresh));
 },[slashOpen,slashVersion,slash,slashReads]);
 // What can follow the command at the start of the message (#1509; design-reference-conversation: "Arguments"): once
 // its name and a space are typed, the words up to the caret are completed by the Engine, as gtmworks filters it for
 // the person's Role; the list opens on what it offers, and a picked one takes the place of the words typed after the
 // command's. Only a command of the list "/" gave (a Skill's chip, words before it, take none). Whether it asked.
 function askArguments(value:string,at:number,known:SlashList|null):boolean {
  const complete=slash?.complete; if(!complete||chips.length) return false;
  const typed=value.slice(0,at);
  const found=/^\/[\w][\w.-]*(?=\s)/.exec(typed); if(!found) return false;
  const name=found[0].toLowerCase();
  if(known&&!known.commands.some(entry=>entry.name.toLowerCase()===name)) return false;
  const read=argumentReads.current; argumentAsking.current=read;
  argumentTimer.current=setTimeout(()=>{ void complete(typed).then(answer=>{
   const box=field.current;
   if(argumentAsking.current===read) argumentAsking.current=null;
   if(read!==argumentReads.current||!box||box.value.slice(0,box.selectionStart??0)!==typed) return;
   if(!answer||!answer.items.length) { setList(current=>current?.after?null:current); return; }
   setPlusOpen(false);
   setList({token:{type:'args',q:typed.slice(answer.from),start:answer.from,end:typed.length},after:found[0],index:0,
    items:answer.items.map(argument=>({kind:'args' as const,insert:`${argument.text} `,argument}))});
  }); },120);
  return true;
 }
 // design-reference: pickPop. The chosen entry takes the token's place, one space after, and the list closes.
 function pickEntry(at:number) {
  if(!list) return;
  const chosen=list.items[at]; if(!chosen) return;
  // A ready-made role a new chat's "@" named opens its card in the gallery (#3238): the words stay in the box under it.
  if(chosen.ready) { closeList(); mention?.open?.(chosen.ready.id); return; }
  // An argument takes the words from where the Engine said up to the caret it was asked for; a caret moved since, the
  // list is out of date and closes with nothing written.
  if(list.after&&(field.current?.selectionStart??list.token.end)!==list.token.end) { closeList(); return; }
  const next=insertToken(text,list.token,chosen.insert);
  // A reference leaves its chip in the box in place of the token (#1501); the next "@" reads its folder again.
  if(chosen.reference) { const picked=chosen.reference; setReferences(current=>[...current.filter(each=>each.kind!==picked.kind||each.value!==picked.value),picked]); referenceRead.current=null; }
  // A Skill leaves its chip in the box in place of the token (#1490): one Skill to a message.
  if(chosen.entry?.skill) setChips([chosen.entry.name]);
  // The next "/" and the next "@" read their lists again.
  slashRead.current=false; mentioning.closed();
  put(next.value,next.caret);
  if(chosen.member) mentioning.pick(next.value,chosen.member,list.token.start);
  // A command written whole asks for what can follow it, as typing its space does; a Skill's chip asks for none (#1918).
  if(chosen.command||chosen.entry&&!chosen.entry.skill) updateList(next.value,next.caret);
 }
 function closeList() {
  argumentReads.current++; argumentAsking.current=null; clearTimeout(argumentTimer.current);
  slashRead.current=false; mentioning.closed(); setList(null);
 }
 function typeKeys(event:KeyboardEvent<HTMLTextAreaElement>) {
  // While it records the field is out of sight but focused (#3985): its keys are the recording's (Escape cancels, Enter
  // sends, on the document), never the field's own history, list or edits.
  // Its caret stays where the words will go: the keys that move it do nothing while it is out of sight.
  if(dictation.recording) { if(/^(Arrow|Home$|End$|PageUp$|PageDown$)/.test(event.key)) event.preventDefault(); return; }
  // A new chat's first message is on its way: what is typed meanwhile begins the next one, here or in the Conversation it becomes.
  if(busy&&!event.nativeEvent.isComposing&&keepLetter(event)) return;
  if(isUndo(event)||isRedo(event)) { event.preventDefault(); travel(isUndo(event)?'undo':'redo'); return; }
  if(list&&list.items.length) {
   if(event.key==='ArrowDown') { event.preventDefault(); setList(current=>current&&{...current,index:(current.index+1)%current.items.length}); return; }
   if(event.key==='ArrowUp') { event.preventDefault(); setList(current=>current&&{...current,index:(current.index-1+current.items.length)%current.items.length}); return; }
   if(event.key==='Enter'||event.key==='Tab') { event.preventDefault(); pickEntry(list.index); return; }
   if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); closeList(); return; }
  }
  // Esc closes a list, or the one a read of arguments on its way would open, and nothing else (A42).
  if(event.key==='Escape'&&(list||argumentAsking.current===argumentReads.current)) { event.preventDefault(); event.stopPropagation(); closeList(); return; }
  // Esc closes the quick help and keeps the "?" (#1509); with nothing open it leaves a queued message being edited, as
  // its Cancel does, or stops the running Turn, as Stop does (A42).
  if(event.key==='Escape'&&!event.nativeEvent.isComposing) {
   if(helping) { event.preventDefault(); event.stopPropagation(); setHelpShut(true); return; }
   if(editing) { event.preventDefault(); event.stopPropagation(); editing.leave(); return; }
   if(stop&&escStops&&!busy) { event.preventDefault(); event.stopPropagation(); void halt(stop); return; }
  }
  // Backspace at the very start of the words takes the Skill's chip out (design-reference-conversation/NOTES.md).
  // References go first, one at a time, the last picked first (#1501).
  if(event.key==='Backspace'&&references.length&&event.currentTarget.selectionStart===0&&event.currentTarget.selectionEnd===0) { event.preventDefault(); dropReference(references.at(-1)!); return; }
  if(event.key==='Backspace'&&chips.length&&event.currentTarget.selectionStart===0&&event.currentTarget.selectionEnd===0) { event.preventDefault(); setChips([]); if(blocked) setBlocked(null); return; }
  const arrow=event.key==='ArrowUp'||event.key==='ArrowDown';
  if(arrow&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.nativeEvent.isComposing&&!busy&&walks(event.key==='ArrowUp')) {
   event.preventDefault(); recall(event.key==='ArrowUp'); return;
  }
  // Ctrl or Cmd + Enter steers while a Turn runs (#1499); Enter alone sends, as ever.
  if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&steerable&&!event.nativeEvent.isComposing) { event.preventDefault(); void steerWords(); return; }
  if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing) { event.preventDefault(); sendPressed(); }
 }
 useEffect(()=>{ const box=field.current; if(caret.current===null||!box) return; if(focusing.current) box.focus(); box.setSelectionRange(caret.current,caretEnd.current??caret.current); selected.current=caret.current; caret.current=null; caretEnd.current=null; },[text]);
 // Recording takes the field's place, so the suggestion list and the "+" menu close as it starts (design-reference:
 // startMic calls closePlus and closePop).
 // Dictating stops a reply read aloud (#1482), so the microphone never hears the Agent's voice.
 const dictation=useComposerDictation({target:voice,keep:openKey,insert:spoken=>{ if(busy) insertLater.current=[...insertLater.current,spoken]; else insertAtCaret(spoken,false,document.activeElement===field.current); },closed:spokenAfterLeaving,field:()=>field.current?.focus(),holds:node=>!!node&&!!box.current?.contains(node),usable:()=>!!box.current&&!box.current.closest('[inert]'),onStart:()=>{ setList(null); setPlusOpen(false); stopReading({quiet:true}); },send:sendWords});
 const hint=dictation.writing&&!dictation.waiting?t('chatDictationWriting'):placeholder; useFitBox(field,text,hint);
 // Send with the words still to come (#3558, #3587): pressed while recording it finishes the recording, and pressed while
 // the words are being written it waits for them (app/composer-mic.tsx); either way the box goes once they are in it,
 // words and files together. A dictation that fails leaves the box unsent with its line. Send keeps the look of a send in
 // flight meanwhile.
 const wordsComing=!!voice&&(dictation.recording||dictation.writing);
 const sendable=canSend||(wordsComing&&!stillBlocked&&!clash&&!tooLong);
 // design-reference: syncComposer's is-morph. When the button turns between the send arrow and the stop square, the new
 // icon pops in, once; typing with the button unchanged, and the first draw, play nothing. The mark goes once it has
// played, so the next change is the only thing that plays it again.
 const shape=stop&&!sendable?'stop':'send';
 const [shapeShown,setShapeShown]=useState(shape); const [morphed,setMorphed]=useState(false);
 if(shape!==shapeShown) { setShapeShown(shape); setMorphed(true); }
 const morph=morphed?'is-morph':'';
 // While it records, Send finishes the recording and sends it (#3587), and says so.
 const sendName=voice&&dictation.recording&&!editing?t('chatDictationSend'):editing?.save??sendLabel;
 // Nor is a new reply read aloud while the microphone records.
 const finishDictation=useRef(dictation.finish); finishDictation.current=dictation.finish;
 useEffect(()=>{ if(!dictation.recording) return; dictating(()=>finishDictation.current(true)); return ()=>dictating(null); },[dictation.recording]);
 // A live voice conversation (#1496), started by "Talk with {Agent}" beside the mic, takes the box's place until End:
 // what the person says goes by this box's own send, and starting it cancels a dictation.
 // A spoken message whose send failed keeps its send key and its words, as a refused typed one does: the same words said
 // again go as they first went, with that key, so a Run the Engine started (its answer lost) is replayed, not started
 // twice. The send answers the request the Engine took it as, so the call knows its own reply.
 const liveRefused=useRef<{words:string,said:string,key:string}|null>(null);
 async function sendSpoken(said:string) {
  const words=said.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu,' ').trim();
  const again=liveRefused.current?.words===words?liveRefused.current:null;
  const text=again?.said??said; const key=again?.key??newId();
  const sent=await send(text,key,[],'',[],[]);
  const failure=failureOf(sent);
  liveRefused.current=failure?{words,said:text,key}:null;
  // Said while a Turn runs, it waits in the queue for its own (#1500): the call knows its request once it is handed
  // over, and weighs the replies that land meanwhile then, so the reply to a message typed in the same words is not its own.
  const accepted=sent&&typeof sent==='object'?'accepted' in sent?sent.accepted:'queued' in sent?await sent.queued:null:null;
  // One that left the queue before the Engine took it (removed, or deleted in another tab) was never sent: the call says
  // so and listens again, so no reply, a typed one in the same words included, is said as its answer.
  if(sent&&typeof sent==='object'&&'queued' in sent&&!accepted) return {failure:'conversationFailed',requests:[]};
  return {failure,requests:requestNamesOf(accepted)};
 }
 // The wake word pauses while the box dictates (#1506).
 const recording=!!voice&&dictation.recording;
 useEffect(()=>{ markDictating(recording); return ()=>markDictating(false); },[recording]);
 const live=useLiveVoice({target:voice,send:sendSpoken,starting:()=>{ if(dictation.recording) dictation.finish(false); setList(null); setPlusOpen(false); },closed:!!editing,over:()=>{
  // Words said and never sent come back as the voice conversation ends: into the box, as a refused message with its key
  // where the box is empty, else after what it holds; or into the draft, where the Conversation was left.
  const lost=liveRefused.current; liveRefused.current=null;
  if(!lost) return;
  if(!openBoxes.has(openKey)) { spokenAfterLeaving(lost.said); return; }
  if(!text.trim()&&!files.length&&!links.length) refused.current={text:lost.said,files:[],links:[],chats:[],key:lost.key};
  const next=text.trim()?`${text.trimEnd()}\n${lost.said}`:lost.said; put(next,next.length);
 }});
 const pathname=usePathname()??''; const search=useSearchParams()?.toString()??'';
 // design-reference: the file input's change handler, with the check the route makes again: nothing is added that could
 // not be sent, and the line says why.
 function chose(event:ChangeEvent<HTMLInputElement>) {
  const picked=Array.from(event.target.files??[]); event.target.value='';
  if(!picked.length) return;
  const next=[...files,...picked]; const problem=conversationFilesProblem(next,text);
  // Another attachment makes it another message, with its own send key (CodeRabbit on #1575): keyFor tells.
  if(attachAny) addFiles(picked);
  else if(problem) setError(fileRefusal(problem)); else { setError(''); setFiles(next); touched(); }
  field.current?.focus();
 }
 // #1494 (design-reference-conversation: "Refused"): files chosen, dropped or pasted into a box that takes any file. One
 // past the size limit, and those past the count, are left out and named in one line; the rest are attached. Files
 // that together pass the request gtmworks takes are refused together, as a pick is.
 function addFiles(picked:File[]) {
  if(busy||!picked.length) return;
  const names=(list:File[])=>new Intl.ListFormat(locale,{type:'conjunction'}).format(list.map(file=>file.name));
  const big=picked.filter(file=>file.size>maxBytes); const empty=picked.filter(file=>!file.size);
  const fitting=picked.filter(file=>file.size>0&&file.size<=maxBytes);
  const room=Math.max(0,maxFiles-files.length); const taken=fitting.slice(0,room); const over=fitting.slice(room);
  const lines:string[]=[];
  if(big.length===1) lines.push(t('attachFileTooLarge',big[0].name,sizeLabel(t,locale,big[0].size)));
  else if(big.length>1) lines.push(t('attachFilesTooLarge',names(big)));
  if(empty.length) lines.push(t('attachEmptyRefused'));
  if(over.length) lines.push(t('attachNotAdded',maxFiles,names(over)));
  const next=[...files,...taken];
  touched();
  if(taken.length&&filesProblem(next,text)) { setError(refusalLine(filesProblem(next,text)!)); return; }
  if(taken.length) { setError(''); setFiles(next); }
  setLeftOut(lines.length?{text:lines.join(' '),link:big.length>0}:null);
 }
 const adding=useRef(addFiles); adding.current=addFiles;
 // Pasting into a box that takes any file: a picture from the clipboard is a "Pasted image", any other file is
 // attached as it is, and words longer than pasteAttachChars go in as one "Pasted content" file, so the box stays
 // readable. A shorter paste goes into the words as usual, with the marks of its lists and the addresses of its links (#5311).
 const puttingIn=useRef(false);
 function pasted(event:ClipboardEvent<HTMLTextAreaElement>) {
  if(dictation.recording) { event.preventDefault(); return; }
  if(busy) return;
  const found=attachAny&&!pictureOfWords(event.clipboardData)?[...event.clipboardData.files]:[];
  // The browser names a picture taken from the clipboard "image.png", or nothing: it is the person's "Pasted image".
  const unnamed=(file:File)=>isThumbnail(file.type)&&(!file.name||/^image\.\w+$/i.test(file.name));
  if(found.length) { event.preventDefault(); const at=new Date(); addFiles(found.map(file=>unnamed(file)?pastedImage(file,at,t,locale):file)); return; }
  const words=pastedWords(event.clipboardData,'words');
  if(attachAny&&words.length>pasteAttachChars) { event.preventDefault(); addPasted(words); return; }
  if(words===event.clipboardData.getData('text/plain')) return;
  event.preventDefault(); puttingIn.current=true; document.execCommand('insertText',false,words); puttingIn.current=false;
 }
 function addPasted(words:string) {
  const tag=[...crypto.getRandomValues(new Uint8Array(2))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  addFiles([new File([words],pastedContentName(new Date(),tag),{type:'text/plain'})]);
 }
 const pasting=useRef(addPasted); pasting.current=addPasted;
 // Files dragged over the Conversation draw the drop layer over the box; dropped anywhere on the Conversation they are
 // attached. Let go elsewhere on the page they are ignored, so the window never opens them.
 useEffect(()=>{
  if(!attachAny) return;
  const carries=(event:DragEvent)=>!!event.dataTransfer&&[...event.dataTransfer.types].includes('Files');
  const area=()=>box.current?.closest('.chat')??box.current?.parentElement??null;
  let depth=0;
  const enter=(event:DragEvent)=>{ if(!carries(event)) return; depth++; setDragging(true); };
  const over=(event:DragEvent)=>{ if(!carries(event)) return; event.preventDefault(); if(event.dataTransfer) event.dataTransfer.dropEffect=area()?.contains(event.target as Node)?'copy':'none'; };
  const leave=(event:DragEvent)=>{ if(!carries(event)) return; depth=Math.max(0,depth-1); if(!depth) setDragging(false); };
  const drop=(event:DragEvent)=>{ if(!carries(event)) return; event.preventDefault(); depth=0; setDragging(false); if(area()?.contains(event.target as Node)) adding.current([...event.dataTransfer!.files]); };
  const end=()=>{ depth=0; setDragging(false); };
  document.addEventListener('dragenter',enter); document.addEventListener('dragover',over); document.addEventListener('dragleave',leave); document.addEventListener('drop',drop); document.addEventListener('dragend',end);
  return ()=>{ document.removeEventListener('dragenter',enter); document.removeEventListener('dragover',over); document.removeEventListener('dragleave',leave); document.removeEventListener('drop',drop); document.removeEventListener('dragend',end); };
 },[attachAny]);
 // design-reference: unattach. The cross takes one off and gives the focus back to the field.
 function remove(index:number) {
  const gone=files[index]; if(gone&&opened===`f:${attachedKey(gone)}`) setOpened(null);
  setFiles(current=>current.filter((_,at)=>at!==index)); touched(); field.current?.focus();
 }
 function removeLink(link:string) {
  if(opened===`l:${link}`) setOpened(null);
  setLinks(current=>current.filter(each=>each!==link)); touched(); field.current?.focus();
 }
 function addLink(link:string) {
  // A message on its way took the links it had: one added now would be lost when it lands, as files are kept out.
  if(busy) return;
  setLinks(current=>current.includes(link)||current.length>=maxLinks?current:[...current,link]); touched(); field.current?.focus();
 }
 const changeCite=(id:string,comment:string)=>{ citing.change(id,comment); touched(); };
 function removeCite(id:string) {
  if(opened===`q:${id}`) setOpened(null);
  citing.remove(id); touched(); field.current?.focus();
 }
 // Put it back as text: pasted content goes into the words after any already there, and its tile goes.
 function putBack(file:File,words:string) {
  setOpened(null); setFiles(current=>current.filter(each=>each!==file));
  const next=text.trim()?`${text.trimEnd()}\n${words}`:words;
  put(next,next.length);
 }
 // The open preview: its tile's own key, and back to its tile when it closes.
 const tiles=useRef<HTMLDivElement>(null);
 const closePreview=()=>{ const was=opened; setOpened(null); requestAnimationFrame(()=>{ const at=[...tiles.current?.querySelectorAll<HTMLElement>('[data-tile]')??[]].find(tile=>tile.dataset.tile===was); at?.querySelector<HTMLButtonElement>('.att__open')?.focus(); }); };
 const openFile=opened?.startsWith('f:')?files.find(file=>`f:${attachedKey(file)}`===opened):undefined;
 const openLink=opened?.startsWith('l:')?links.find(link=>`l:${link}`===opened):undefined;
 const openChat=opened?.startsWith('c:')?linking.chats.find(chat=>`c:${chat.id}`===opened):undefined;
 const openCite=opened?.startsWith('q:')?cites.find(cite=>`q:${cite.id}`===opened):undefined;
 const [cursorTaken,setTaken]=useState(0);
 // An inert box (behind the phone drawer) leaves the request to the frame, which focuses it once the drawer has closed.
 // Asked words go only in an empty box: a message already there (one that failed, waiting for Try again) keeps its words,
 // and so its send key. What was asked to be pasted is put in as a paste is: in an empty box as words, else (or when it is long) as a file beside them.
 useEffect(()=>{ const take=()=>{ if(!field.current||field.current.closest('[inert]')) return; const words=takeComposerFocus(search?`${pathname}?${search}`:pathname); if(words===null) return; const paste=takeComposerPaste(); const attached=!!paste&&(paste.length>pasteAttachChars||!!field.current.value); if(attached) pasting.current(paste); const said=words||(attached?'':paste); if(said&&!field.current.value) { caret.current=said.length; setText(said); }
  // A field the person went to while the page was on its way keeps the cursor. Else it goes after the words left in the box, wherever they stood (#5236).
  const at=document.activeElement; if(at===field.current||!said&&at?.matches(writtenIn)) return; field.current.focus(); setTaken(now=>now+1); }; take(); return onComposerFocus(take); },[pathname,search]);
 // The next message is written in the same box: the button that sent this one, disabled a moment later, does not keep the focus (ADR 0074, #5236).
 // The cursor just taken goes after what the box holds, once a draft kept there is drawn, which comes back as the box does.
 useLayoutEffect(()=>{ const box=field.current; if(cursorTaken&&box&&document.activeElement===box) box.setSelectionRange(box.value.length,box.value.length); },[cursorTaken]);
 // What was typed before that, or while a send or a stop was on its way, follows it, as the box opens and not a moment later: a
 // letter typed between the two took its place (#5263). Not at the first draw, whose draft is not in the box yet.
 const sentFrom=useRef(false);
 useLayoutEffect(()=>{
  const back=sentFrom.current; sentFrom.current=busy;
  const letters=!busy&&(back||cursorTaken)&&document.activeElement===field.current?takeLetters():''; if(letters) document.execCommand('insertText',false,letters);
 },[busy,cursorTaken]);
 const writeOn=()=>{ if(ownKeyboard()) field.current?.focus(); };
 // A control of the chat that goes by its own act, as a request answered, a reply tried again or a Turn stopped, leaves the cursor in the box (#5254).
 useEffect(()=>{ const chat=field.current?.closest<HTMLElement>('.chat'); return chat&&ownKeyboard()?holdFocus(chat,()=>field.current):undefined; },[]);
 // Words typed after a press outside the box go in it (#5263).
 useEffect(()=>takeStrayKeys(()=>field.current),[]);
 function sendPressed() {
  if(busy||flying.current||dictation.sending) return;
  if(voice&&dictation.recording) { dictation.finishAndSend(); return; }
  if(voice&&dictation.writing) { dictation.sendWhenWritten(); return; }
  void submit();
 }
 // The dictation's words are in: the box goes with them at the caret, as the box (its chips, references and linked
 // Conversations with it).
 function sendWords(words:string) {
  // A message still on its way empties the box as it lands: the words wait for that, as every sentence does.
  if(busy) { if(words) insertLater.current=[...insertLater.current,words]; return; }
  const at=field.current?.selectionStart??text.length; const before=text.slice(0,at);
  const added=words?(before&&!/\s$/.test(before)?' ':'')+words:'';
  // The words are in the box first, so a send refused before it goes (too long, a command with a file) keeps them.
  const spoken=before+added+text.slice(at);
  if(words) put(spoken,at+added.length);
  void submit(text,files,'',links,spoken);
 }
 // A message that did not go is back in the box: its words in the field with the Members they mention, its cites as the tiles they were.
 function putSaid(said:string) { const words=citing.take(answering.take(said)); mentioning.take(words,answering.mentions(said)); setText(words); }
 // `spoken`: the box's words with a dictation's put in (#3558, #3587), sent as the box.
 async function submit(said=text,carried=files,after='',linked=links,spoken?:string) {
  if(dictation.recording) dictation.finish(false);
  // A second press before the first one's draw sends nothing more (#877): one press, one message.
  // The chosen Skill goes first, as the message's "/skill" (#1490).
  const fromBox=spoken!==undefined||said===text;
  if(spoken!==undefined) said=spoken; const chip=fromBox?chips[0]:undefined;
  // The Conversations linked in the box go with a message from the box (#1505), and stay in it should the send not go.
  const chats=fromBox?linking.chats:[];
  // The board the box shows as seen now, and what was put into the message (#5173): another beside it later is not this message's.
  const carries=carriesNow(); const put=hasThing(carries);
  // The picked references go after it and before the words, as the Engine's own references (#1501).
  if(fromBox) said=withAll(said);
  // The message it answers is not words of its own (#5083): alone it is no message.
  if(!(answering.words(said).trim()||carried.length||linked.length||chats.length||put)||busy||flying.current||reading.current) return;
  if(fromBox&&(stillBlocked||clash)) return;
  // Words past the limit are not sent; an early message's come back to the box, whose line then says why.
  if(messageTooLong(said)) { if(!fromBox&&said!==text) setText(said+after); return; }
  // Files or links with a "/" sent before the list has come: it is read first, so a command never goes with an attachment.
  // The send is held meanwhile (a second Enter sends nothing, and the box takes no words), and let go if it is refused.
  if(fromBox&&(carried.length||linked.length||chats.length||put||cites.length||replyTo||people.length)&&slash&&!slashList&&leading.startsWith('/')) {
   flying.current=true; setBusy(true);
   const fresh=await slash.read().catch(()=>null);
   flying.current=false; setBusy(false);
   // A list that could not be read cannot say whether the words name a command: nothing is sent, and the box stays as it is.
   if(!fresh) { setError('conversationHermesFailed'); return; }
   setSlashList(fresh);
   if(clashes(fresh,leading)) return;
  }
  const problem=filesProblem(carried,said);
  // A refused early message (#1417) stays in the box as it was typed: the box held nothing of it until now.
  // One from the box keeps its words and its chips as they are.
  if(problem) { setError(refusalLine(problem)); if(!fromBox&&said!==text) setText(said+after); return; }
  // The words a send takes name the Agent they go to, even when an early Enter sends words the box no longer holds (#3238).
  reportCall(answering.words(said));
  flying.current=true; sends.current+=1; walk.current=notWalking;
  setBusy(true); setError(''); setList(null); slashRead.current=false; mentioning.closed(); touched();
  flights.fly(sendButton.current);
  const key=keyFor(said,carried,linked,chats.map(chat=>chat.id),carries); setOpened(null); setLinkField(false);
  // The words waiting aside go with the message as `rest`, and wait nowhere else meanwhile: a refusal sets them aside again.
  const rest=[heldAfter.current,after].filter(Boolean).join('\n'); heldAfter.current='';
  // Not sent as it was: they wait on, behind what is in the box now. A refused message says its own line, and theirs only
  // if it was up.
  const waitOn=(named=true)=>{ heldAfter.current=rest; setAside(now=>named||now?rest:''); };
  if(drawn) { setText(rest); setFiles([]); setLinks([]); citing.clear(); answering.clear(); if(chats.length) linking.clear(); if(put) carrying.clear(); } else setText(citesOf(answering.words(said)).words);
  // `rest` goes with the message: a place that moves to another page when it is sent (a new chat) hands it on there.
  if(chip) setChips([]);
  if(fromBox&&references.length) setReferences([]);
  setBlocked(null);
  going.current={text:said,files:carried.map(file=>file.name),key,...(rest?{after:rest}:{}),links:[...linked],chats:chats.map(({id,title})=>({id,title})),carries:[...carries]};
  const answered=await send(said,key,carried,rest,[...linked],chats,false,carries).finally(()=>{ flying.current=false; });
  setBusy(false);
  const failure=failureOf(answered);
  // What a board is to the chat may be why, or have changed since: the chip is read again.
  carrying.again();
  // A command the Role does not allow comes back as it was typed, with the line that says who can run it (#1490).
  if(answered&&typeof answered==='object'&&'blocked' in answered) { setBlocked({name:said.trim().split(/\s/)[0]||answered.name,line:answered.blocked}); waitOn(); putSaid(said); setFiles(carried); return; }
  if(!failure&&place?.person&&slash) { const name=said.trim().split(/\s/)[0]; if(slashList?.commands.some(entry=>entry.name===name)) countCommandUse(place.person,name); }
  if(answered&&typeof answered==='object'&&'fill' in answered) { waitOn(); setFiles([]); undo.reset(); refused.current=null; caret.current=citesOf(answered.fill).words.length; putSaid(answered.fill); return; }
  // A refused message goes back alone with its send key, so Try again replays a Run the Engine did start; the words typed
  // after an early Enter wait aside and come back once it is sent.
  if(failure) { setError(failure); refused.current={text:said,files:carried,links:linked,chats:chats.map(chat=>chat.id),carries:keysOf(carries),key}; waitOn(false); putSaid(said); setFiles(carried); setLinks(linked); if(chats.length) linking.set(chats); if(put) carrying.set(carries); keepRefused(said,carried,rest,key,linked,chats,carries); }
  else { heldAfter.current=''; setAside(''); setText(rest); setFiles([]); setLinks([]); citing.clear(); answering.clear(); if(chats.length) linking.clear(); if(put) carrying.clear(); undo.reset(); refused.current=null; }
 }
 async function halt({run}:{run:()=>Promise<string|null>}) {
  setBusy(true); setError('');
  const failure=await run();
  setBusy(false);
  if(failure) setError(failure);
 }
 // Esc in the chat stops the running Turn (#1509, A42; Hermes Desktop's use-composer-esc-cancel.ts): pressed while the
 // focus is in the chat but in no field (the box's own Esc is typeKeys'), with no menu, list or dialog open over it, and
 // not already taken by what has the focus.
 const escaped=useRef<(event:globalThis.KeyboardEvent)=>void>(()=>{});
 escaped.current=event=>{
  if(event.key!=='Escape'||event.defaultPrevented||!stop||!escStops||busy) return;
  const active=document.activeElement as HTMLElement|null;
  if(active&&(['INPUT','TEXTAREA','SELECT'].includes(active.tagName)||active.isContentEditable)) return;
  const chat=box.current?.closest('.chat');
  if(active&&active!==document.body&&!chat?.contains(active)) return;
  if(!box.current||box.current.closest('[inert]')) return;
  const covered=[...document.querySelectorAll('dialog[open],[role="dialog"],[role="menu"],[role="listbox"],[aria-modal="true"]')].some(over=>over.getClientRects().length>0);
  if(covered) return;
  event.preventDefault();
  void halt(stop);
 };
 useEffect(()=>{
  const heard=(event:globalThis.KeyboardEvent)=>escaped.current(event);
  window.addEventListener('keydown',heard); return ()=>window.removeEventListener('keydown',heard);
 },[]);
 // The words steered into the running Turn leave the box, and their files, once the Engine took them; refused, they stay, with the reason.
 async function steerWords() {
  if(!steer||!steerable||busy||flying.current||reading.current) return;
  if(dictation.recording) dictation.finish(false);
  const said=text.trim(); const carried=files;
  const problem=filesProblem(carried,said); if(problem) { setError(refusalLine(problem)); return; }
  flying.current=true; setBusy(true); setError(''); setList(null); touched();
  const failure=await steer.run(said,carried,carriesNow()).finally(()=>{ flying.current=false; });
  setBusy(false);
  if(failure) { setError(failure); return; }
  // The words typed after an early Enter whose message was refused come back, as a send's would (#1837).
  const rest=heldAfter.current; heldAfter.current=''; setAside('');
  setText(rest); setFiles(now=>now.filter(file=>!carried.includes(file))); undo.reset(); refused.current=null; field.current?.focus();
 }
 // Floating out of its dock (#1507, app/floating-box.tsx): the box's own class and its grip or bar, in a private
 // Conversation only; any other box gets none.
 const floated=useBoxFloat();
 const attachBox=floated?.attach;
 // The floating box watches this element: live voice replaces it, and the box drawn again after is a new one.
 const boxRef=useCallback((node:HTMLDivElement|null)=>{ box.current=node; attachBox?.(node); },[attachBox]);
 if(live.panel) return live.panel;
 const attached=files.length+links.length+linking.chats.length+things.length; const onlyMentions=people.length>0&&!attached&&!cites.length&&!replyTo; const onlyCites=cites.length>0&&!attached&&!replyTo&&!people.length; const onlyAnswer=!!replyTo&&!attached&&!cites.length&&!people.length;
 // The line under the box: words past the limit say so while they are there; otherwise the last refusal.
 const line=tooLong?tooLongLine:error;
 return <>{openFile&&<FilePreview key={opened} file={openFile} agent={agent} close={closePreview} remove={()=>remove(files.indexOf(openFile))} putBack={words=>putBack(openFile,words)}/>}
  {openLink&&<LinkPreview key={opened} link={openLink} agent={agent} close={closePreview} remove={()=>removeLink(openLink)}/>}
  {openChat&&<LinkedChatPreview key={opened} chat={openChat} agent={agent} close={closePreview} remove={()=>{ setOpened(null); linking.remove(openChat.id); touched(); field.current?.focus(); }}/>}
  {openCite&&<CiteEditor key={opened} cite={openCite} agent={agent} change={comment=>changeCite(openCite.id,comment)} close={()=>{ setOpened(null); field.current?.focus(); }} send={()=>{ setOpened(null); field.current?.focus(); sendPressed(); }} remove={()=>removeCite(openCite.id)}/>}
 <div ref={boxRef} className={`composer${dictation.recording?' is-rec':''}${dragging||linking.layer||carrying.layer?' is-drag':''}${floated?.className??''}`}>{floated?.head}
  {/* The lines inside the top of the box (#1478; design-reference-conversation: .composer__ctx), drawn as the draft
     comes back, so a screen reader hears it restored as the box opens. */}
  {editing&&<div className="composer__lines" role="status"><p className="composer__ctx"><ShellIcon name="pencil"/><span>{editing.line}</span>
   <button type="button" className="link-btn" onClick={()=>{ editing.leave(); field.current?.focus(); }}>{editing.cancel}</button></p></div>}
  {(restored||lost.length>0||cleared||!!aside&&!busy)&&<div className="composer__lines" role="status">
   {!!aside&&!busy&&<p className="composer__ctx"><ShellIcon name="unsent"/><span>{t('draftAside')}</span><button type="button" className="link-btn link-btn--strong" onClick={()=>{ heldAfter.current=''; setAside(''); put(aside,aside.length); }}>{t('draftUndo')}</button></p>}
   {restored&&!aside&&<p className="composer__ctx"><ShellIcon name="unsent"/><span>{t(maybeSent?'draftMaybeSent':'draftRestored')}</span><button type="button" className="link-btn link-btn--strong" onClick={undoDraft}>{t('draftUndo')}</button></p>}
   {lost.length>0&&<p className="composer__ctx composer__ctx--lost"><ShellIcon name="alert"/><span>{lostLine(t,locale,lost)}</span>
    {attach&&<button type="button" className="link-btn" onClick={()=>picker.current?.click()}>{t('plusAttach')}</button>}</p>}
   {cleared&&<p className="composer__ctx composer__ctx--done"><ShellIcon name="check"/><span>{t('draftCleared')}</span></p>}
  </div>}
  {/* A command the Role does not allow, or a command with an attachment (#1490; design-reference-conversation: the line
     inside the box): why Send is off, and the one press that clears it. */}
  {(stillBlocked||clash)&&<div className="composer__lines" role="status">{stillBlocked&&blocked?<p className="composer__ctx composer__ctx--block"><ShellIcon name="lock"/><span>{blocked.line}</span>
    <button type="button" className="link-btn" onClick={()=>{ const rest=chips.length?text:text.replace(/^\s*\S+\s*/,''); setChips([]); setBlocked(null); put(rest,0); }}>{t('commandRemove',blocked.name)}</button></p>
   :<p className="composer__ctx composer__ctx--block"><ShellIcon name="alert"/><span>{t(onlyMentions?'teamChatCommandWithMention':onlyAnswer?'teamChatCommandWithReply':onlyCites?'commandWithCite':'commandWithAttachment')}</span>
    <button type="button" className="link-btn" onClick={()=>{ setFiles([]); setLinks([]); citing.clear(); answering.clear(); mentioning.clear(); linking.clear(); carrying.clear(); touched(); field.current?.focus(); }}>{t(onlyMentions?'teamChatMentionsRemove':onlyAnswer?'teamChatReplyRemove':onlyCites?'commandRemoveCites':cites.length?'commandRemoveAttached':attached>1?'commandRemoveFiles':'commandRemoveFile')}</button></p>}</div>}
  {chips.length>0&&<div className="boxchips">{chips.map(chip=><span key={chip} className="rchip-set"><span className="rchip" aria-label={t('slashSkillChip',chip)}><ShellIcon name="spark"/><span className="rchip__n" dir="ltr">{chip}</span></span>
   <button type="button" className="rchip__x" aria-label={t('slashRemoveSkill',chip)} onClick={()=>{ setChips([]); if(blocked) setBlocked(null); field.current?.focus(); }}><ShellIcon name="x"/></button></span>)}</div>}
  {references.length>0&&<div className="boxchips boxchips--refs">{references.map(reference=><ReferenceChip key={`${reference.kind}:${reference.value}`} reference={reference}
   remove={()=>{ dropReference(reference); field.current?.focus(); }}/>)}</div>}
  {carry&&!editing&&<CarriedChips carrying={carrying} agent={agent||teamAgent||''} board={!boardless} after={()=>{ touched(); field.current?.focus(); }}/>}
  {/* Read replies aloud is on (#1482): the quiet line at the top of the box, with Turn off. */}
  <ReadRepliesLine off={()=>field.current?.focus()}/>
  {attachAny?(files.length>0||links.length>0||linking.chats.length>0||cites.length>0||!!replyTo)&&<div ref={tiles} className="att-row" role="list" aria-label={t('attachedList')} onKeyDown={event=>{ if(event.key==='Escape'&&opened) { event.preventDefault(); event.stopPropagation(); closePreview(); } }}>
   {replyTo&&<div data-tile="answer" className="att-slot"><AnswerTile to={replyTo} agent={teamAgent??''} onRemove={()=>{ answering.clear(); touched(); field.current?.focus(); }}/></div>}
   {cites.map(cite=>{ const id=`q:${cite.id}`; return <div key={id} data-tile={id} className="att-slot"><CiteTile cite={cite} open={opened===id} onOpen={()=>setOpened(was=>was===id?null:id)} onRemove={()=>removeCite(cite.id)}/></div>; })}
   {files.map((file,index)=>{ const id=`f:${attachedKey(file)}`; return <div key={id} data-tile={id} className="att-slot"><FileTile file={file} open={opened===id} onOpen={()=>setOpened(was=>was===id?null:id)} onRemove={()=>remove(index)}/></div>; })}
   {links.map(link=>{ const id=`l:${link}`; return <div key={id} data-tile={id} className="att-slot"><LinkTile link={link} open={opened===id} onOpen={()=>setOpened(was=>was===id?null:id)} onRemove={()=>removeLink(link)}/></div>; })}
   {linking.chats.map(chat=>{ const id=`c:${chat.id}`; return <div key={id} data-tile={id} className="att-slot"><LinkedChatTile chat={chat} open={opened===id} onOpen={()=>setOpened(was=>was===id?null:id)} onRemove={()=>{ if(opened===id) setOpened(null); linking.remove(chat.id); touched(); field.current?.focus(); }}/></div>; })}</div>
  :files.length>0&&<div className="composer__files">{files.map((file,index)=><AttachedImage key={attachedKey(file)} file={file} remove={()=>remove(index)}/>)}</div>}
  <input ref={picker} type="file" className="composer__file-input" accept={attachAny?undefined:imageTypes.join(',')} multiple hidden tabIndex={-1} aria-hidden="true" onChange={chose}/>
  {list&&!dictation.recording&&<MentionPop listId={listId} label={t('mentionSuggestions')} items={list.items} index={list.index} pick={pickEntry} slash={slash&&list.token.type==='/'?{q:list.token.q}:undefined} none={list.none} references={list.items.some(item=>item.reference)} after={list.after}/>}
  {helping&&!list&&!dictation.recording&&<QuickHelp id={`${listId}-help`} commands={slashList?[...commands.map(entry=>({name:entry.command,description:t(entry.label)})),...slashList.commands]:null} close={()=>{ setHelpShut(true); field.current?.focus(); }}
   pick={name=>{ const next=`${name} `; put(next,next.length); updateList(next,next.length); }}/>}
  <div className="composer__row">
   {dictation.recording?dictation.cancel:<PlusMenu open={plusOpen} setOpen={next=>{ if(next) { closeList(); setLinkField(false); } setPlusOpen(next); }} agents={callable} commands={commands} attach={attach} anyFile={attachAny} pickFile={()=>picker.current?.click()} insert={insertAtCaret}
    board={carry&&!editing&&carrying.putBack?{name:carrying.board?.name??'',put:()=>{ carrying.putBack?.(); field.current?.focus(); }}:undefined}
    link={attachAny&&linksOffered&&!busy?{open:linkField,agent,add:addLink,set:setLinkField}:undefined} agent={voice?.agent}/>}
   {shortcuts&&!dictation.recording&&<div className="composer__shortcuts">
    {attach&&<button type="button" onClick={()=>picker.current?.click()}><ShellIcon name="clip"/>{t('composerAttach')}</button>}
    {commands.length>0&&<button type="button" disabled={busy} onClick={()=>insertAtCaret('/',true)}><ShellIcon name="slash"/>{t('plusCommands')}</button>}
   </div>}
   <textarea ref={field} className="composer__input" {...{[earlyEnterBox]:''}} dir="auto" rows={1} autoFocus={focus} readOnly={busy} aria-busy={busy} aria-label={label??t('conversationMessage')} placeholder={hint} value={text} aria-autocomplete="list" aria-expanded={!!list&&!dictation.recording} aria-controls={list&&!dictation.recording?listId:undefined} aria-activedescendant={list&&list.items.length&&!dictation.recording?`${listId}-${list.index}`:undefined}
    onChange={typed} onSelect={event=>{ selected.current=event.currentTarget.selectionStart; }} onKeyDown={typeKeys} onFocus={()=>void loadEmojiTable()} onPaste={pasted}/>
   {dictation.recording&&dictation.wave}
   {dictation.recording&&dictation.clock}
   {voice&&!dictation.recording&&dictation.tip}
   {voice?dictation.button:<button type="button" className="composer__btn composer__mic" aria-disabled="true" aria-label={`${t('chatDictation')} · ${t('soon')}`} title={t('soon')}><ShellIcon name="mic"/></button>}
   {!dictation.recording&&live.button}
   {/* While a Turn runs and the box has words (#1499): Stop as a quiet circle, then Steer, then Send, as the approved
       design draws them; Send stays the one solid button. */}
   {steerable&&stop&&<button type="button" className="composer__btn" aria-label={stop.label} title={stop.label} disabled={busy} onClick={()=>void halt(stop)}><ShellIcon name="stop"/></button>}
   {steerable&&steer&&<button type="button" className="composer__steer" aria-label={steer.label} title={steer.label} disabled={busy} onClick={()=>{ writeOn(); void steerWords(); }}><ShellIcon name="steer"/><span>{steer.name}</span></button>}
   {stop&&shape==='stop'?<button ref={sendButton} type="button" className="composer__send is-stop" aria-label={stop.label} title={stop.label} disabled={busy} onClick={()=>void halt(stop)} onAnimationEnd={()=>setMorphed(false)}><svg key="stop" className={`gw-icon ${morph}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg></button>
   :<button ref={sendButton} type="button" className="composer__send" aria-label={sendName??t('conversationSend')} title={sendName} aria-busy={dictation.sending||undefined} disabled={!sendable||busy||readingFiles||dictation.sending} onClick={()=>{ writeOn(); sendPressed(); }} onAnimationEnd={()=>setMorphed(false)}>{editing?<ShellIcon key="save" name="check"/>:<ShellIcon key="send" name="send" className={morph}/>}</button>}
  </div>
  {/* A message the Engine could not take stays in the box (#877): the line says why it was not sent, and Try again
     sends it again with the same key, so a Run the Engine did start is the one it replays. */}
  {line===agentsOlder&&voice?<p className="composer-error"><AgentsOlder company={voice.company} onUpdated={()=>setError('')}/></p>:line&&<p role="alert" className="composer-error" data-outcome={notSent.has(line)?'not-sent':undefined}>{t(line,maxFiles)}
   {line==='signedOut'&&<> <a className="link-btn" href={signInHref()}>{t('signInAgain')}</a></>}
   {notSent.has(line)&&canSend&&<> <button type="button" className="link-btn" disabled={busy} onClick={()=>void submit()}>{t('conversationSendAgain')}</button></>}</p>}
  {leftOut&&<p role="alert" className="composer-error">{leftOut.text}{leftOut.link&&linksOffered&&<> <button type="button" className="composer-error__link" onClick={event=>{ event.stopPropagation(); setPlusOpen(false); setLinkField(true); }}>{t('attachLinkInstead')}</button></>}</p>}
  {dictation.error&&<p role="alert" className={`composer-error${dictation.waiting?' is-waiting':''}`}>{t(dictation.error)}{dictation.help}</p>}
  {dragging&&<DropLayer/>}
  {!dragging&&linking.layer&&<ChatDropLayer chat={linking.layer} agent={agent}/>}
  {!dragging&&carrying.layer&&<CarriedDropLayer thing={carrying.layer}/>}
  {carry&&<p className="sr-only" role="status" data-said="carried">{carrying.said}</p>}
  {linkChats&&<p className="sr-only" role="status" data-said="chat">{linking.said}</p>}
  {flights.drawn}
 </div></>;
}

// A reference picked from "@" (#1501; design-reference-conversation: the chip's card): a filled chip with its kind's mark,
// whose card opens on hover and on keyboard focus and says what it is and where it lives: a file, folder or image of the
// Agent's own work folder; a link whose page the Agent fetches, with Open in a new tab (nothing of it loads here until
// then); a tool, with what it is for. × takes it out.
function ReferenceChip({reference,remove}:{reference:Reference,remove:()=>void}) {
 const {t}=useI18n(); const [cardId]=useState(()=>`ref-${newId()}`);
 const name=referenceName(reference);
 const kindWords={file:'referenceFile',folder:'referenceFolder',image:'referenceImage',url:'referenceLink',tool:'referenceTool'} as const;
 return <span className="rchip-set rchip-set--ref" data-ref={reference.kind}>
  <span className="rchip" tabIndex={0} aria-label={t('referenceChip',t(kindWords[reference.kind]),name)} aria-describedby={cardId}><ShellIcon name={referenceIcons[reference.kind]}/><bdi className="rchip__n" dir="auto">{name}</bdi></span>
  <span className="rchip__card" role="tooltip" id={cardId}>
   <strong><bdi dir="auto">{name}</bdi></strong>
   <span>{reference.kind==='url'?t('referenceLinkCard'):reference.kind==='tool'?(reference.description||t('referenceToolCard')):t('referenceWorkCard',reference.value)}</span>
   {reference.kind==='url'&&<a className="link-btn link-btn--strong" href={reference.value} target="_blank" rel="noopener noreferrer">{t('referenceOpen')}</a>}
  </span>
  <button type="button" className="rchip__x" aria-label={t('referenceRemove',name)} onClick={remove}><ShellIcon name="x"/></button>
 </span>;
}

// "2 attachments could not be restored: a.pdf and b.png. Attach them again." Each name is its own, in its own direction,
// joined as the interface's language joins a list.
function lostLine(t:(key:string,...values:unknown[])=>string,locale:string,lost:string[]):ReactNode {
 const names=new Intl.ListFormat(locale,{type:'conjunction'}).formatToParts(lost).map((part,at)=>part.type==='element'?<bdi key={at} dir="auto">{part.value}</bdi>:part.value);
 const [before,after]=(lost.length===1?t('draftLostOne','\u0001'):t('draftLostMany',lost.length,'\u0001')).split('\u0001');
 return <>{before}{names}{after}</>;
}

// One image chosen for the message (#1327): the thumbnail a message's image is (.file-thumb), read in this browser from
// the picked file, so nothing is uploaded before Send; its chip under it names it and keeps the cross that takes it off.
// Pressing the thumbnail opens the image large in the preview dialog a Library file opens in (app/preview-dialog); closing it
// (its cross, Escape or a press on the backdrop) hands the keyboard back to the thumbnail, the text and the other
// images untouched. The image read for it is let go once it is taken off or sent.
// Each picked file keeps its own key while others are taken off, so its thumbnail is not read again.
const attachedKeys=new WeakMap<File,string>();
const attachedKey=(file:File)=>{ let key=attachedKeys.get(file); if(!key) { key=newId(); attachedKeys.set(file,key); } return key; };
function AttachedImage({file,remove}:{file:File,remove:()=>void}) {
 const {t}=useI18n();
 // The image opened large: the URL the thumbnail was drawn from.
 const [shown,setShown]=useState<string|null>(null);
 const opener=useRef<HTMLButtonElement>(null); const thumb=useRef<HTMLImageElement>(null); const url=useRef<string|null>(null);
 // The picked file is read through a URL of this page alone, made while the thumbnail is drawn and let go after.
 useEffect(()=>{
  const made=URL.createObjectURL(file); url.current=made; if(thumb.current) thumb.current.src=made;
  return ()=>{ url.current=null; URL.revokeObjectURL(made); };
 },[file]);
 return <><span className="file-thumb">
  <button ref={opener} type="button" className="file-thumb__open" aria-label={t('attachPreview',file.name)} onClick={()=>setShown(url.current)}>
   {/* eslint-disable-next-line @next/next/no-img-element -- the picked file itself, read in this browser */}
   <img ref={thumb} alt=""/>
  </button>
  <span className="file-chip"><ShellIcon name="clip"/><bdi dir="auto">{file.name}</bdi><button type="button" onClick={remove} aria-label={t('attachRemove',file.name)}><ShellIcon name="x"/></button></span></span>
  {shown&&<PreviewDialog title={<bdi dir="auto">{file.name}</bdi>} onClosed={()=>{ setShown(null); opener.current?.focus(); }}>
   {/* eslint-disable-next-line @next/next/no-img-element -- the picked file itself, read in this browser */}
   <figure className="pv-fig"><img className="pv-img" src={shown} alt={file.name}/></figure>
  </PreviewDialog>}
 </>;
}
// design-reference: plusMenuHTML, togglePlus, closePlus, closeMenus and the menu's keys. Opening focuses its first entry;
// Escape and a second press give the focus back to "+"; Tab and a click outside only close it. The label names only
// what the menu holds for this Member (design-reference: plusLabel). Its open state is the composer's, so opening the
// suggestion list closes it (#154).
// In a box that takes any file (#1494), Attach a file says the limits under it, and Add a link follows it: it turns the
// menu into the link field (`linkField`), which Esc or Cancel closes, the focus back on "+".
function PlusMenu({open,setOpen,agents,commands,attach,anyFile=false,pickFile,insert,link,agent,board}:{/** The board beside the chat whose chip was taken off (#5173). */ board?:{name:string,put:()=>void},open:boolean,setOpen:(open:boolean)=>void,agents:CallableAgent[],commands:Command[],attach:boolean,anyFile?:boolean,pickFile:()=>void,insert:(text:string)=>void,agent?:string,link?:{open:boolean,agent:string,add:(link:string)=>void,set:(open:boolean)=>void}}) {
 const {t}=useI18n();
 const place=useComposerPlace();
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 const items=()=>[...menu.current?.querySelectorAll<HTMLButtonElement>('.menu__item')??[]];
 useEffect(()=>{
  if(!open) return;
  items()[0]?.focus();
  const outside=(event:MouseEvent)=>{ const target=event.target as Node; if(!menu.current?.contains(target)&&!button.current?.contains(target)) setOpen(false); };
  document.addEventListener('click',outside);
  return ()=>document.removeEventListener('click',outside);
 },[open]); // eslint-disable-line react-hooks/exhaustive-deps -- focus its first entry once it opens, not on every draw
 // The link field closes on a press outside it, as the menu does; Esc and Cancel give the focus back to "+".
 const field=useRef<HTMLDivElement>(null); const fieldOpen=!!link?.open; const setField=link?.set;
 useEffect(()=>{
  if(!fieldOpen||!setField) return;
  const outside=(event:MouseEvent)=>{ const target=event.target as Node; if(!field.current?.contains(target)&&!button.current?.contains(target)) setField(false); };
  document.addEventListener('click',outside);
  return ()=>document.removeEventListener('click',outside);
 },[fieldOpen,setField]);
 const closeField=()=>{ link?.set(false); button.current?.focus(); };
 // "Link a conversation…" (#3706, CRITIQUE Fix 1): offered while this box takes a linked Conversation, a private
 // Conversation's on the Engine's socket; it turns the menu into the picker of the person's own and the Team chats.
 const linkTarget=useChatLinkStore().target; const [picking,setPicking]=useState(false);
 const closePicker=(focus:boolean)=>{ setPicking(false); if(focus) button.current?.focus(); };
 const close=(focus:boolean)=>{ setOpen(false); if(focus) button.current?.focus(); };
 const pick=(text:string)=>{ setOpen(false); insert(text); };
 const keys=(event:KeyboardEvent)=>{
  const list=items(); const at=list.indexOf(document.activeElement as HTMLButtonElement);
  const move=(index:number)=>{ event.preventDefault(); list[index]?.focus(); };
  if(event.key==='ArrowDown') move((at+1)%list.length);
  else if(event.key==='ArrowUp') move((at-1+list.length)%list.length);
  else if(event.key==='Home') move(0);
  else if(event.key==='End') move(list.length-1);
  else if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
  else if(event.key==='Tab') setOpen(false);
 };
 // design-reference: plusLabel. It names only what the menu holds for this Member, in the menu's order (#1608): Attach,
 // Add a link and Connect apps first (#2707), then the Agents and the Commands.
 const parts=[attach&&t('plusPartAttach'),attach&&anyFile&&link&&t('plusPartLink'),place&&t('plusPartApps'),agents.length>0&&t('plusPartCall'),commands.length>0&&t('plusPartCommands')];
 const label=`${t('chatMore')}: ${parts.filter(Boolean).join(t('plusPartsJoin'))}`;
 return <>
  {open&&<div className="menu" role="menu" aria-label={t('chatMore')} ref={menu} onKeyDown={keys}>
   {/* design-reference-conversation: "The + menu" (#1608, #2707). Attach a file and Add a link come first, with the limits
       under Attach, then Connect apps (#2707), so a picture and an App are one press away however many Agents the Company
       has; the Agents and Commands follow after a line. */}
   {attach&&<button type="button" className="menu__item" role="menuitem" onClick={()=>{ setOpen(false); pickFile(); }}>
    <ShellIcon name="clip"/><span className="menu__t">{anyFile?<><span>{t('plusAttach')}</span><span className="menu__d">{t('attachLimits',maxFiles)}</span></>:t('plusAttach')}</span></button>}
   {attach&&anyFile&&link&&<button type="button" className="menu__item" role="menuitem" onClick={event=>{ event.stopPropagation(); setOpen(false); link.set(true); }}>
    <ShellIcon name="link"/><span className="menu__t">{t('attachLink')}</span></button>}
   {board&&<button type="button" className="menu__item" role="menuitem" onClick={()=>{ setOpen(false); board.put(); }}>
    <ShellIcon name="eye"/><span className="menu__t" title={board.name||undefined}>{board.name?t('carriedPutBack',board.name):t('carriedPutBackUnnamed')}</span></button>}
   {linkTarget&&<button type="button" className="menu__item" role="menuitem" onClick={event=>{ event.stopPropagation(); setOpen(false); setPicking(true); }}>
    <ShellIcon name="chat"/><span className="menu__t">{t('chatLinkPickItem')}</span></button>}
   {/* design-reference: plusMenuHTML's open-apps item, opened for the Agent this box writes to (#2704). */}
   {place&&<ConnectApps place={place} agent={agent} close={()=>setOpen(false)} opener={()=>button.current}/>}
   {(attach||place)&&(agents.length>0||commands.length>0)&&<div className="menu__sep" role="separator"/>}
   {agents.length>0&&<div className="menu__label">{t('plusCallAgent')}</div>}
   {agents.map(agent=><button key={agent.id} type="button" className="menu__item menu__item--agent" role="menuitem" title={agent.name} onClick={()=>pick(`@${agent.name} `)}>
    <span aria-hidden="true"><AgentFace agent={agent.id} size={20}/></span><bdi className="menu__t">{agent.name}</bdi></button>)}
   {commands.length>0&&<>{agents.length>0&&<div className="menu__sep" role="separator"/>}<div className="menu__label">{t('plusCommands')}</div></>}
   {commands.map(command=><button key={command.command} type="button" className="menu__item" role="menuitem" onClick={()=>pick(`${command.command} `)}>
    <ShellIcon name="slash"/><span className="menu__t">{t(command.label,command.agent)}</span><span className="menu__hint menu__code">{command.command}</span></button>)}
   {/* Read replies aloud (#1482): the person's own switch, after the product's entries, in their own Conversation only. */}
   <ReadRepliesSwitch close={()=>close(true)}/>
  </div>}
  {picking&&linkTarget&&<LinkChatPicker conversation={linkTarget} agents={agents} close={closePicker}/>}
  {link?.open&&<div ref={field}><LinkField agent={link.agent} add={added=>{ link.set(false); link.add(added); }} cancel={closeField}/></div>}
  <button type="button" ref={button} className="composer__btn" aria-haspopup="menu" aria-expanded={open||fieldOpen||picking} aria-label={label} onClick={()=>picking?closePicker(true):fieldOpen?closeField():open?close(true):setOpen(true)}><ShellIcon name="plus"/></button>
 </>;
}

export async function postMessage(body:object,path='/api/conversations') {
 return (await postMessageAnswer(body,path)).failure;
}
// The same post, with what an accepted one answered: a message the Engine took names its Run, and whether the Engine
// queued it behind another (#877).
// `lost` (#2878, #2946): no answer could be read (none came, or its body was not the route's), so the server may have
// taken the send; a caller that cannot read the session says it may have gone, never that it did or did not. An
// accepted send whose body cannot be read still has no failure, as before, for the callers that read the session.
export async function postMessageAnswer(body:object,path='/api/conversations'):Promise<PostedAnswer> {
 return await answerOf((body as {conversation?:unknown}).conversation,()=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
}
export type PostedAnswer={failure:string|null,answer:Accepted|null,lost?:true};
async function answerOf(conversation:unknown,ask:()=>Promise<Response>):Promise<PostedAnswer> {
 let response:Response;
 try { response=await ask(); }
 catch { return {failure:'conversationFailed',answer:null,lost:true}; }
 try {
  if(!response.ok) return {failure:((await response.json()).error as string)||'conversationFailed',answer:null};
 } catch { return {failure:'conversationFailed',answer:null,lost:true}; }
 const answer=await response.json().catch(()=>undefined) as Accepted|null|undefined;
 tellMoved(conversation,answer?.moved);
 return answer===undefined?{failure:null,answer:null,lost:true}:{failure:null,answer};
}
// A private message sent (#4240): one whose answer was lost is asked again under its send key, which the server answers with
// the Turn it started, never a second one. With no answer at all the message may be in the chat, and the box says so. A
// browser off its network sends nothing, so there the message did not go.
const askedTimes=3, firstAskWait=1000;
export async function sendAnswered(fields:Record<string,unknown>,files:File[]):Promise<PostedAnswer> {
 const offline=navigator.onLine===false;
 for(let asked=1;;asked++) {
  const said=files.length?await postMessageWithFilesAnswer(fields,files):await postMessageAnswer(fields);
  if(!said.lost||offline) return said;
  if(asked>=askedTimes) return said.failure?{...said,failure:'conversationMaybeSent'}:said;
  await new Promise(resolve=>setTimeout(resolve,firstAskWait*2**(asked-1)));
 }
}

// A message that carries images goes as a form, the images themselves beside the fields a text-only send posts (#155):
// the route refuses what the Engine cannot read before anything is stored. Every other field is the same, and so is the
// answer: one the Engine took names its Run (#880).
export async function postMessageWithFilesAnswer(fields:Record<string,unknown>,files:File[],path='/api/conversations'):Promise<PostedAnswer> {
 const form=new FormData();
 // A list (a message's links, #1494) goes as one field each.
 for(const [key,value] of Object.entries(fields)) if(Array.isArray(value)) for(const each of value) form.append(key,String(each)); else if(value!==undefined) form.append(key,String(value));
 for(const file of files) form.append('files',file);
 return await answerOf(fields.conversation,()=>fetch(path,{method:'POST',body:form}));
}
