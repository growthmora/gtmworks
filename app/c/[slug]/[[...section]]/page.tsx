import { i18n } from '@/lib/i18n.mjs';
import { sections } from '@/lib/navigation';
import { drawnFrom } from '@/lib/screen-read';
import { EmptyState } from '@/components/paperclip/EmptyState';
import { Inbox } from 'lucide-react';
import Page from '@/app/page-frame';
import Skills, { skillsHead } from './skills';
import Library from './library';
import { BoardView } from './board-screen';
import { boardPath, boardScreen } from './board-screen-read';
import { HomeView } from './home-screen';
import { InboxView } from './inbox-screen';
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
 if(boardPath(address)) return <BoardView slug={slug} {...drawnFrom(await boardScreen({slug,path:address,card:asked.card,board:asked.board}))}/>;
 if(address==='home') return <HomeView slug={slug} {...drawnFrom(await homeScreen({slug,asked}))}/>;
 if(address==='approvals') return <InboxView slug={slug} message={asked.message} {...drawnFrom(await inboxScreen({slug,view:asked.view,asked}))}/>;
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
