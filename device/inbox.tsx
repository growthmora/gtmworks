import { useSearchParams } from 'next/navigation';
import type { ComponentProps } from 'react';
import { InboxView } from '@/app/c/[slug]/[[...section]]/inbox-screen';

/** The Inbox, with the message its address carries, which its page on the server takes from the request. */
export function Inbox(given:Omit<ComponentProps<typeof InboxView>,'message'>) {
 return <InboxView {...given} message={useSearchParams().get('message')??undefined}/>;
}
