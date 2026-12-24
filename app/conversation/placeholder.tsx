'use client';
// The transcript while the Conversation is still loading (#172, #1753).
import { useHydrated } from '@/lib/hydrated';
import { useConversationText } from '@/app/conversation/text';
import { ChatLines } from '@/app/conversation/placeholder-lines';

// The transcript while the Conversation is still loading (#172; design-reference: skeletonHTML): the person's message,
// a reply with its face, and a reply with a card.
// `ask` is a script the server's HTML runs where the placeholder stands, as it is parsed, before the page's code: it marks
// the placeholder `data-held` when the browser holds what the page will draw at once, which keeps it out of sight however
// late that code arrives (#172, #1072). The page drawn in the browser has no such question: it is never rendered there.
export function ChatPlaceholder({ask}:{ask?:string}) {
 const {c}=useConversationText();
 const drawnHere=useHydrated();
 // The mark is the parser's, never React's: the hydrated element keeps it without a mismatch.
 return <div className="transcript sk-hold" aria-busy="true" suppressHydrationWarning>{ask&&!drawnHere&&<script dangerouslySetInnerHTML={{__html:ask}}/>}<span className="sr-only">{c('chatLoading')}</span><ChatLines/></div>;
}
