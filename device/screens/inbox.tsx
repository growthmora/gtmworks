import { useSearchParams } from 'next/navigation';
import type { InboxScreen } from '@/app/c/[slug]/[[...section]]/inbox-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['inbox'],()=>import('@/app/c/[slug]/[[...section]]/inbox-screen'));
/** The Inbox, with the message its address carries, which its page on the server takes from the request. */
function Inbox({slug,person,data}:Given) { const {InboxView}=useCode(); return <InboxView slug={slug} person={person} data={data as InboxScreen} message={useSearchParams().get('message')??undefined}/>; }
export const inbox:Draws<'inbox'>={inbox:Inbox};
