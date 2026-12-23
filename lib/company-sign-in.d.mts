import type { SupabaseClient } from '@supabase/supabase-js';
import type { SignInProvider } from './engine/providers.mjs';
// What a Company's subscription is (#384, ADR 0018): a sign-in on the root profile of the Company's own Engine is
// `connected`; one an earlier version left on the Company's profile is `mainAgentOnly`, and one left on an Agent's own
// profile is `someAgentsOnly`. `noEngine` is the one plain state of a Company whose Engine is not made or not answering.
export type SubscriptionState='connected'|'mainAgentOnly'|'someAgentsOnly'|'notConnected';
// One subscription account of the root's (#618), as the Engine would use it now (#4488): `exhausted` while it is out of usage, null when the Engine
// did not say, and `dead` once its provider refused its sign-in. `account` is the Engine's id for it, never a credential or the Engine's label. The
// email it is signed in with is present only in an Administrator's answer (#4163), null when not known.
export type SubscriptionAccount={provider:SignInProvider,account:string,exhausted:boolean|null,dead?:true,email?:string|null,older?:true,stateOlder?:true};
// A provider's `dead`: the Engine took its only sign-in out of its pool once it was refused for good (#4488).
export type CompanySignIns={profile:string|null,profiles:string[]|null,signIns:Record<SignInProvider,{state:SubscriptionState,flow:'device_code'|'external',dead?:true}>|null,accounts?:SubscriptionAccount[]|null,keysOut?:string[]|null,agentsOut?:AgentsOut,agentsUnread?:true,noEngine?:boolean,unread?:boolean};
export function readCompanySignIns(db:SupabaseClient,request:{company:string,keysOut?:boolean,owner?:boolean}):Promise<CompanySignIns>;
// By Agent id: each provider out for that Agent with its reset time, and each model the Engine cooled for it as
// `provider/model` (#3430), or null when its pool was not read (#3406). `agentsUnread`: some Agent's entry is null.
export type AgentsOut=Record<string,Record<string,string|null>|null>|null;
export type CompanyKeysOut={keysOut:string[]|null,agentsOut?:AgentsOut,agentsUnread?:true,noEngine?:true};
export function readCompanyKeysOut(db:SupabaseClient,request:{company:string}):Promise<CompanyKeysOut>;
export function changeCompanySignIn(db:SupabaseClient,request:{company:string,provider:unknown,intent:unknown,session?:unknown,account?:unknown}):Promise<{status:number,body:Record<string,unknown>}>;
