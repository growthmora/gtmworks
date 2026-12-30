import type { SessionMessage } from './engine.mjs';
export type SessionSearchRead={state:'found',hits:{session:string,root:string,snippet:string,message?:SessionMessage}[]}|{state:'missing'|'refused'|'unreachable',hits:null};
export type SearchableConversation={id:string,session?:string|null,profile?:string|null};
export type OwnHits={items:{id:string,snippet:string,message?:number}[],failed:boolean};
export function ownMessageHits(reads:SessionSearchRead[],conversations:SearchableConversation[],numberOf?:(message:SessionMessage,profile:string)=>number|null):OwnHits;
export function withArchivedHits<T extends SearchableConversation>(found:OwnHits,archived:T[],read:(archived:T[])=>Promise<SessionSearchRead[]>,numberOf?:(message:SessionMessage,profile:string)=>number|null):Promise<OwnHits>;
