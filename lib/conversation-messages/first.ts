import 'server-only';
import { conversationMessagesPage, type Database } from '../conversation-messages';
import type { ConversationMessage } from '../conversations';

// A private Conversation's first messages read as its page is drawn (#3028). Where each concern of the Conversation lives:
// docs/conversation-code.md.

// The newest 50 messages of the Conversation, read by the server beside the page's other reads and handed to the transcript
// (app/conversation/engine-page.ts `served`), so they come with the page instead of after the browser's code has run and asked
// for them: on a busy machine that wait, not the read, is most of the time to the first message (docs/measurements/
// member-load.md). It is the read `/api/conversations?intent=read` answers, with its checks: only the Conversation's own person
// reads it, and an answer it cannot give is the state the browser's read would say, so the page draws nothing of its own and
// the browser's read answers as before. The browser reads again once it runs, so the page stays as fresh as it was.
type Found={id:string,agent_id:string|null,agent_name:string,hermes_session_id?:string|null,lead_opening?:boolean,person_id?:string,created_at?:string};
export type FirstMessages={state:'found',messages:ConversationMessage[],nextOffset:number,hasMore:boolean}|{state:'none'|'notSeen'|'missing'|'agentMissing'|'refused'|'unreachable'|'unread'};

/** @param person the reader; a Conversation of another person is not read (`refused`). */
export async function firstMessagesOf(db:Database,company:string,found:Found,person:string):Promise<FirstMessages> {
 if(found.person_id!==person) return {state:'refused'};
 const read=await conversationMessagesPage(db,company,found,{offset:0,limit:50}).catch(()=>null);
 if(!read) return {state:'unread'};
 // Handed to the browser as the route's answer is: plain JSON.
 return JSON.parse(JSON.stringify(read)) as FirstMessages;
}
