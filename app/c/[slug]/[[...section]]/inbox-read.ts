import { supabase } from '@/lib/supabase';
import { approvalQueue, doneQueue, questionsWaiting, type DoneItem, type WaitingItem } from '@/lib/approval-queue';
import type { Question } from '@/lib/agent-questions/words.mjs';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';
import { canCreateCard } from '@/lib/card-permissions.mjs';
import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { sectionBack, type Asked } from './section-read';

type InboxScreen={
 company:string,
 /** Whether the reader may write: every Role but Viewer. */
 writer:boolean,
 /** Whether the Company has the Plan board, whose notifications Mentions and Board updates are. */
 plan:boolean,
 /** The view open; null is Waiting on you. */
 view:'done'|'mentions'|'updates'|null,
 /** The reader's own rows and the questions left for them; `unread` when either could not be read. */
 waiting:{items:WaitingItem[],questions:Question[],unread:boolean},
 /** What the reader decided: how many, or with `more` at least how many. The items themselves come with their own view alone. */
 done:{count:number,more:boolean,unread:boolean,items:DoneItem[]},
};

/** All that the Inbox is drawn from besides the Engine's boards and the Plan board's notifications, which the browser reads
 * (ADR 0030), with the values of its address. */
export async function inboxScreen({slug,view:shown,asked}:{slug:string,view?:string,asked:Asked}):Promise<ScreenRead<InboxScreen>> {
 const [db,{reader,ends}]=await Promise.all([supabase(),screenReader(slug,sectionBack(slug,'approvals',asked))]);
 if(ends) return ends;
 const {user,company,role}=reader;
 const [{items,available},done,left,plan]=await Promise.all([approvalQueue(db,company.id,user.id,role),doneQueue(db,company.id,user.id),questionsWaiting(db,company.id),
  planBoardRuns()&&db.rpc('addons_on',{c:company.id}).then(({data,error})=>!error&&Array.isArray(data)&&data.includes('plan-board'),()=>false)]);
 const view=shown==='done'||plan&&(shown==='mentions'||shown==='updates')?shown:null;
 return {kind:'screen',person:user.id,data:{company:company.id,writer:canCreateCard({role}),plan,view,
  waiting:{items,questions:left.questions,unread:!available||!left.available},
  done:{count:done.items.length,more:done.more,unread:!done.available,items:view==='done'?done.items:[]}}};
}
