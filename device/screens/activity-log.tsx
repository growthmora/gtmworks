import type { LogHead, LogRest } from '@/app/c/[slug]/log/screen-read';
import { apart } from '../apart';
import { restOf } from '../landed';
import type { Draws, Given } from '../screens';

const useCode=apart(['log'],()=>import('@/app/c/[slug]/log/screen'));
function Log({slug,person,data}:Given) { const {LogView}=useCode(); return <LogView slug={slug} person={person} data={data as LogHead} rest={restOf<LogRest>(data as object)}/>; }
export const activityLog:Draws<'activityLog'>={log:Log};
