// What the rest of a Conversation's page tells the control of its model and thinking level (#5604, app/conversation/chat-choice.tsx):
// /model or /reasoning typed in the box opens it, and an answer to a send names the models the Conversation was moved between.
export type Moved={from:string,to:string};
type Control={open:()=>void,moved:(moved:Moved)=>void};
const drawn=new Map<string,Control>();
/** The control of a Conversation while it is drawn; what it returns lets it go. */
export function choiceDrawn(conversation:string,control:Control) {
 drawn.set(conversation,control);
 return ()=>{ if(drawn.get(conversation)===control) drawn.delete(conversation); };
}
/** Opens it; false where none is drawn. */
export function openChoice(conversation:string) { const control=drawn.get(conversation); control?.open(); return !!control; }
export function tellMoved(conversation:unknown,moved?:Moved) { if(moved&&typeof conversation==='string') drawn.get(conversation)?.moved(moved); }
