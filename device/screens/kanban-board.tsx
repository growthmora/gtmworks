import type { BoardScreen } from '@/app/c/[slug]/[[...section]]/board-screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['kanban','new-task'],()=>import('@/app/c/[slug]/[[...section]]/board-screen'));
function Board({slug,person,data}:Given) { const {BoardView}=useCode(); return <BoardView slug={slug} person={person} data={data as BoardScreen}/>; }
// Work is never drawn: its read says which board it opens.
export const kanbanBoard:Draws<'kanbanBoard'>={kanban:Board,'new-task':Board,section:()=>null};
