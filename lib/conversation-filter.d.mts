export type ConversationShow='current'|'archived'|'both';
export type ConversationStatus='running'|'waiting'|'idle';
export type ConversationSort='updated'|'created'|'tokens';
export type ConversationChoices={show:ConversationShow,statuses:ConversationStatus[],agents:string[],sort:ConversationSort,q:string};
export type FilterableConversation={id:string,agent:string,agentName:string,title:string,line?:string,at:string,created:string,tokens:number|null,status:ConversationStatus,archived:boolean};
export type ConversationViewCursor={id:string,at:string,created:string,tokens:number|null,archived:boolean};
export type ConversationAgentChoice={id:string,name:string,count:number};
export type ConversationView<T>={items:T[],shown:number,total:number,sort:ConversationSort,
 choices:{status:Record<ConversationStatus,number>,agents:ConversationAgentChoice[]},
 without:{status:Partial<Record<ConversationStatus,number>>,agents:Record<string,number>}};
export const conversationStatuses:readonly ConversationStatus[];
export const conversationSorts:readonly ConversationSort[];
export function conversationChoices(asked?:Partial<Record<keyof ConversationChoices,unknown>>):ConversationChoices;
export function conversationView<T extends FilterableConversation>(items:T[],asked?:Partial<Record<keyof ConversationChoices,unknown>>):ConversationView<T>;
export function conversationViewPage<T extends FilterableConversation>(items:T[],asked:Partial<Record<keyof ConversationChoices,unknown>>,after:ConversationViewCursor|null,size:number):ConversationView<T>&{next:ConversationViewCursor|null};
export function cursorTokens(value:unknown):number|null;
