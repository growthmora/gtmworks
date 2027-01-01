import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import { WorkTabs } from '@/app/work-tabs';
import Board from './board';
import type { BoardScreen } from './board-screen-read';

/** The Kanban board, or New task over it, drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function BoardView({slug,person,data:board}:{slug:string,person:string,data:BoardScreen}) {
 const {t}=i18n();
 return <Page title={t(board.creating?'newCard':'kanbanBoard')} tabs={<WorkTabs slug={slug} plan={!!board.plan}/>} holds={{tools:true}} actions={<div id="work-head-tools" className="work-head-tools"/>}><main className="content" data-kanban><Board key={board.company} {...board} slug={slug} me={person}/></main></Page>;
}
