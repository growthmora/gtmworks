import { referenceWords } from './reference-text.mjs';

// A Conversation's title, wherever it is named (the sidebar, its own page's head, All conversations): the first line of
// its first message, else that message's first file when it carries images alone (#155), else its Agent's name. The
// database names it by the same rule for All conversations' list and title search (public.conversation_title,
// 20270415999993), which hands its title over as `body`.
// A message that starts with references (#1501) is named by its words, or by its references' names when it is nothing else.
/** @param {{body?:string|null,file?:string|null,agent:string}} chat */
export function conversationTitle({body,file,agent}) {
 return (body&&referenceWords(body).split('\n')[0])||file||agent;
}
