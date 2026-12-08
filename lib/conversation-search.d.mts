export const messagesPerGroup: number;
export type SessionSearchRead={state:'found',hits:{session:string,root:string,snippet:string}[]}|{state:'missing'|'refused'|'unreachable',hits:null};
export type SearchableConversation={id:string,session?:string|null,archived:boolean};
export function ownMessageHits(reads:SessionSearchRead[],conversations:SearchableConversation[]):{items:{id:string,snippet:string}[],failed:boolean};
