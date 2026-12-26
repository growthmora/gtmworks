import type { SessionMessage } from './engine.mjs';
export type SessionSearchRead={state:'found',hits:{session:string,root:string,snippet:string,message?:SessionMessage}[]}|{state:'missing'|'refused'|'unreachable',hits:null};
export type SearchableConversation={id:string,session?:string|null,archived:boolean,profile?:string|null};
export function ownMessageHits(reads:SessionSearchRead[],conversations:SearchableConversation[],numberOf?:(message:SessionMessage,profile:string)=>number|null):{items:{id:string,snippet:string,message?:number}[],failed:boolean};
