import { i18n } from '@/lib/i18n.mjs';
import { sections } from '@/lib/navigation';
import { drawnFrom } from '@/lib/screen-read';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import { pageAlert } from '@/lib/page-alert.mjs';
import Home from './home';
import Skills, { skillsHead } from './skills';
import Library from './library';
import Board from './board';
import { boardPath, boardScreen } from './board-screen-read';
import { WorkTabs } from '@/app/work-tabs';
import Waiting from './waiting';
import { InboxHead, InboxMarkAll, InboxNotes, InboxDone } from '@/app/inbox';
import { catalogueAddon } from '@/lib/addons.mjs';
import { homeScreen } from './home-read';
import { inboxScreen } from './inbox-read';
import { libraryScreen } from './library-read';
import { skillsScreen } from './skills-read';
import { sectionScreen, type Asked } from './section-read';

// The Inbox and Home (inbox-read.ts, home-read.ts, #5790), Skills and the Library (skills-read.ts, library-read.ts, #5787)
// are each drawn from their screen's read, and any other address under the Company leads where section-read.ts says;
// GET /api/screens/inbox, home, skills, library and section answer the same.
export default async function CompanyPage({params,searchParams}:{params:Promise<{slug:string,section?:string[]}>,searchParams:Promise<Asked&{message?:string,view?:string,add?:string}>}) { const {t}=i18n();
 const {slug,section:parts}=await params; const asked=await searchParams; const address=parts?.join('/')||'chats';
 // The Kanban board (spec #2118, #2154): the Company's Engine's own Kanban board at work/kanban. Its frame is drawn here
 // from its screen's read (board-screen-read.ts, #5788), which GET /api/screens/kanban and /api/screens/new-task answer too,
 // and the browser reads its columns and Tasks after (ADR 0030). A Task opens over it at ?card=<its id> in the Engine's Task
 // window (#835), which the board draws and reads itself. New task (/work/new) is the board with its New task open (#836); a
 // Viewer gets the board alone. The board's old addresses are sent on by the same read.
 if(boardPath(address)) { const {person,data:board}=drawnFrom(await boardScreen({slug,path:address,card:asked.card,board:asked.board}));
  return <Page title={t(board.creating?'newCard':'kanbanBoard')} tabs={<WorkTabs slug={slug} plan={!!board.plan}/>} holds={{tools:true}} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board key={board.company} {...board} slug={slug} me={person}/></main></Page>; }
 if(address==='home') {
  const {data}=drawnFrom(await homeScreen({slug,asked}));
  return <Page title={t('home')}><main className="content"><Home slug={slug} home={data}/></main></Page>;
 }
 if(address==='approvals') {
  // Inbox (#3706, #3997): its head says what is there; Mentions and Board updates are the person's Plan board
  // notifications, and Done is the items they decided, read from existing waiting_items rows.
  const {person,data:{company,writer,plan,view,waiting,done}}=drawnFrom(await inboxScreen({slug,view:asked.view,asked}));
  return <Page title={t('inbox')} heading={<InboxHead slug={slug} company={company} plan={plan} drawn={waiting.items.length} doneDrawn={{count:done.count,more:done.more}}/>} actions={<InboxMarkAll slug={slug} plan={plan}/>}><main className="content" data-kanban={view?undefined:true}>
   {view==='done'?<InboxDone items={done.items} failed={done.unread}/>:view?<InboxNotes slug={slug} plan={catalogueAddon('plan-board')?.path??'plan'} view={view}/>:<Waiting key={`${company}:waiting`} company={company} slug={slug} writer={writer} me={person} items={waiting.items} questions={waiting.questions} unread={waiting.unread} message={pageAlert(asked.message,t)}
   people={{slug}}/>}</main></Page>;
 }
 if(address==='skills') {
  const {person,data}=drawnFrom(await skillsScreen({slug,add:asked.add!==undefined,asked})), title=t('skills');
  const head=skillsHead({slug,title,canAdd:data.canAdd,adding:data.adding});
  return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills person={person} slug={slug} read={data}/></main></Page>;
 }
 if(address==='library') {
  const {data}=drawnFrom(await libraryScreen({slug,asked}));
  return <Page title={t('library')}><main className="content"><Library key={data.company} slug={slug}/></main></Page>;
 }
 const {data:{section}}=drawnFrom(await sectionScreen({slug,section:address,asked}));
 const title=t(sections[section]);
 return <Page title={title}><main className="content"><section className="panel"><h2>{title}</h2><EmptyState icon={Inbox} message={t('noDataToDisplayYet')}/></section></main></Page>;
}
