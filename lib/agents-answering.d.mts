// keysOut: what the Agent's own profile's pool found out, each provider with its reset time or null; null when unread (#3406).
export type AnsweringAgent={id:string,name:string,model:string|null,fallback:{model:string|null}|null,keysOut?:Record<string,string|null>|null};
// `reading`: still on its first read, a key's quota (#4660).
export type AnsweringAccount={provider:string,on:boolean,out:boolean|null,dead?:boolean,key?:boolean,reading?:boolean};
export type AnsweringOption={provider:string,providerName:string,model:string};
export type ProviderState='working'|'limit'|'off'|'signedOut'|'removed'|'reading'|'unknown'|'none';
export type AgentAnswer={id:string,name:string,state:'answering'|'fallback'|'stopped'|'unsure'|'reading',model:string|null,provider:string|null,until:string|null};
export type Answering={state:'all'|'fallback'|'stopped'|'unknown'|'reading',agents:AgentAnswer[],count:number,provider:string|null,reason:ProviderState|null,until:string|null,
 fallback:string|null,suggestion:AnsweringOption|null,unsure:string[],noFallback:boolean};
export function agentsAnswering(read:{agents:AnsweringAgent[],accounts:AnsweringAccount[]|null,known:string[],limits:Record<string,string>|null,options:AnsweringOption[]|null}):Answering;
