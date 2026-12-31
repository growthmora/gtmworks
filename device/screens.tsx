import type { ReactNode } from 'react';
import type { MovedScreen } from '@/lib/device-screens.mjs';
import { ConversationsView } from '@/app/c/[slug]/conversations/screen';
import type { ConversationsScreen } from '@/app/c/[slug]/conversations/screen-read';

type Draw=(given:{slug:string,person:string,data:unknown})=>ReactNode;
/** What draws each screen of the one list (lib/device-screens.mjs) from its read: the component its page on the server draws. */
export const screens:Record<MovedScreen,Draw>={
 conversations:({data,...at})=><ConversationsView {...at} data={data as ConversationsScreen}/>,
};
