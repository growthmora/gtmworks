import 'server-only';
import { conversationMessagesPage, type Database, type Found } from '../conversation-messages';
import { conversationReadGate } from '../conversation-access';
import type { ConversationMessage } from '../conversations';

// A private Conversation's first messages read as its page is drawn (#3028). Where each concern of the Conversation lives:
// docs/conversation-code.md.

// The newest 50 messages of the Conversation, read by the server beside the page's other reads and handed to the transcript
// (app/conversation/engine-page.ts `served`), so they come with the page instead of after the browser's code has run and asked
// for them: on a busy machine that wait, not the read, is most of the time to the first message (docs/measurements/
// member-load.md). It is the read `/api/conversations?intent=read` answers, with its checks: the Conversation's owner or
// an Administrator of its Company reads it (lib/conversation-access), and an answer it cannot give is the state the
// browser's read would say, so the page draws nothing of its own and the browser's read answers as before. The browser
// reads again once it runs, so the page stays as fresh as it was.
export type FirstMessages={state:'found',messages:ConversationMessage[],nextOffset:number,hasMore:boolean}|{state:'none'|'notSeen'|'missing'|'agentMissing'|'refused'|'unreachable'|'unread'};

/** @param person the reader; a Conversation of another person is not read (`refused`) unless they are its Company's
 * Administrator. */
export async function firstMessagesOf(db:Database,company:string,found:Found,person:string):Promise<FirstMessages> {
 if(!found.person_id) return {state:'refused'};
 const gate=await conversationReadGate(db,{company,person,owner:found.person_id});
 if(gate==='missing') return {state:'refused'};
 if(gate==='failed') return {state:'unread'};
 const read=await conversationMessagesPage(db,company,found,{offset:0,limit:50}).catch(()=>null);
 if(!read) return {state:'unread'};
 // Handed to the browser as the route's answer is: plain JSON.
 return JSON.parse(JSON.stringify(read)) as FirstMessages;
}
