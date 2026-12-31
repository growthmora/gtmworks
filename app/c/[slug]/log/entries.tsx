import type { LogRow } from '@/lib/activity-log.mjs';
import { entrySaid, feedSaid, type LiveRoutines, type LogPeople, type SeenTasks } from '@/lib/activity-log-read';
import type { I18n } from '@/lib/i18n.mjs';
import { EntryDrawn, FeedDrawn } from './entry-drawn';
export { WhoFace } from './entry-drawn';

// A row of the log read and drawn in one step, where the server holds the row and draws the line itself.
type Told={row:LogRow,people:LogPeople,t:I18n['t'],slug?:string,role?:string,routines?:LiveRoutines};
export const FeedText=({row,people,t,...told}:Told)=><FeedDrawn said={feedSaid(entrySaid(row,people,t,told))}/>;
export const LogEntry=({row,people,me,t,faceSize,...told}:Told&{me:string,faceSize?:number,tasks?:SeenTasks})=>
 <EntryDrawn said={entrySaid(row,people,t,told)} me={me} t={t} faceSize={faceSize}/>;
