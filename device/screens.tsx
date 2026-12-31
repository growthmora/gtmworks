import type { ReactElement } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import { ConversationsView } from '@/app/c/[slug]/conversations/screen';

/** What a screen is drawn from (device/app.tsx): the parts of its address by name (lib/device-screens.mjs), and its read. */
type Given={slug:string,params:Record<string,string>,person:string,data:never,rest?:Promise<never>};
export type Draw=(given:Given)=>ReactElement|null;

/** Code that is asked for once, as its screen is; what did not come is asked for again. */
const later=<File,>(load:()=>Promise<File>,draw:(file:File,given:Given)=>ReactElement)=>{
 let coming:Promise<Draw>|undefined;
 return ()=>coming??=load().then((file):Draw=>given=>draw(file,given),error=>{ coming=undefined; throw error; });
};
/** Code the app's first load has. */
const loaded=(draw:Draw)=>{ const now=Promise.resolve(draw); return ()=>now; };
const board=later(()=>import('@/app/c/[slug]/[[...section]]/board-screen'),({BoardView},given)=><BoardView {...given}/>);

/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. All
 * conversations is in the app's first load; the code of every other comes as its read does (scripts/device-size.mjs). */
const screens:Record<MovedScreen,()=>Promise<Draw>>={
 conversations:loaded(given=><ConversationsView {...given}/>),
 home:later(()=>import('@/app/c/[slug]/[[...section]]/home-screen'),({HomeView},given)=><HomeView {...given}/>),
 inbox:later(()=>import('./inbox'),({Inbox},given)=><Inbox {...given}/>),
 kanban:board,
 'new-task':board,
 whiteboards:later(()=>import('@/app/c/[slug]/work/whiteboards/screen'),({WhiteboardsView},given)=><WhiteboardsView {...given}/>),
 whiteboard:later(()=>import('@/app/c/[slug]/work/whiteboards/[board]/screen'),({WhiteboardView},given)=><WhiteboardView {...given} board={given.params.board}/>),
 // Work is never drawn: its read says which board it opens.
 section:loaded(()=>null),
 plan:later(()=>import('./plan-board'),({PlanBoard},given)=><PlanBoard {...given}/>),
 'plan-run':later(()=>import('@/app/c/[slug]/plan/runs/[mention]/screen'),({PlanRunView},given)=><PlanRunView {...given}/>),
 numbers:later(()=>import('@/app/c/[slug]/numbers/screen'),({NumbersView},given)=><NumbersView {...given} rest={given.rest!}/>),
 log:later(()=>import('@/app/c/[slug]/log/screen'),({LogView},given)=><LogView {...given} rest={given.rest!}/>),
 // A run is read afresh each time it opens, so its time is the page's (app/c/[slug]/routines/[agent]/runs/[session]/routine-run.tsx).
 'routine-run':later(()=>import('@/app/c/[slug]/routines/[agent]/runs/[session]/screen'),({RoutineRunView},given)=><RoutineRunView {...given} agent={given.params.agent} session={given.params.session}/>),
};
/** What draws a screen, asked for with its read (device/reads.ts). */
export const drawingOf=(screen:MovedScreen)=>screens[screen]();
