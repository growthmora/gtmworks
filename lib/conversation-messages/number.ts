import 'server-only';
import type { SessionMessage } from '../engine.mjs';
import { pageMessages } from '../conversation-messages';

// A result of the search box in a private Conversation opens it at the message its words are in, as one in a Team chat does
// (#5082, lib/team-chat-search.ts).
/** The number a Conversation's page draws this message under, read as the page reads it; null for one it draws as nobody's words:
 * a line, a notice or a summary of the Engine's. */
export function drawnNumber(message:SessionMessage,profile:string):number|null {
 return pageMessages([message],[],[],'',{profile},false).find(one=>one.author!=='engine')?.id??null;
}
