import type { WhiteboardsScreen } from '@/app/c/[slug]/work/whiteboards/screen-read';
import type { WhiteboardScreen } from '@/app/c/[slug]/work/whiteboards/[board]/screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useList=apart(['whiteboards'],()=>import('@/app/c/[slug]/work/whiteboards/screen')), useBoard=apart(['whiteboard'],()=>import('@/app/c/[slug]/work/whiteboards/[board]/screen'));
function Whiteboards({slug,data}:Given) { const {WhiteboardsView}=useList(); return <WhiteboardsView slug={slug} data={data as WhiteboardsScreen}/>; }
function Whiteboard({slug,params,person,data}:Given) { const {WhiteboardView}=useBoard(); return <WhiteboardView slug={slug} board={params.board} person={person} data={data as WhiteboardScreen}/>; }
export const whiteboards:Draws<'whiteboards'>={whiteboards:Whiteboards,whiteboard:Whiteboard};
