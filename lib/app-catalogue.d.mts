export type AppCategory='ads'|'content'|'communication'|'analytics'|'sales'|'more';
export type AppSource='remote'|'own'|'custom';
/** What the own-tool card is filled with for a command server the Owner runs (decision 0079). */
export type AppPreset={readonly command:string,readonly args:readonly string[],readonly keys?:readonly {readonly name:string,readonly file?:true}[]};
/** `command`: a command server the Owner added, which runs in the Company's work sandbox (#459). */
export type AppAuth='oauth'|'header'|'none'|'command';
/** A vendor that refuses OAuth dynamic client registration (#914): the install settings that hold its own client, and the
 *  page that tells the install's Owner how to make it. */
export type AppOAuthClient={readonly id:string,readonly secret:string,readonly guide:string};
export type App={readonly key:string,readonly name:string,readonly mark:string,readonly category:AppCategory,readonly source:AppSource,readonly url?:string,readonly docs?:string,readonly tokenPage?:string,readonly auth?:AppAuth,readonly care?:'customers'|'money',readonly preset?:AppPreset,readonly oauthClient?:AppOAuthClient,readonly fields?:readonly AppField[]};
/** What a person types before the App can sign in (#4864): a server of their own, or the client they made at the vendor. */
export type AppField={readonly name:string,readonly prompt:string,readonly required:boolean,readonly is:'address'|'clientId'|'clientSecret'};
export function serverAddressOk(value:unknown):value is string;
export type OAuthClient={id:string,secret?:string};
export type AppState='connected'|'waiting'|'attention'|'unchecked'|'off'|'checking';
/** One visible Agent's view of one app. `state` null: its profile could not be read now. `own` false: the Agent still
 *  runs on the main Agent's profile, so nothing can be turned on for it alone. */
/** `url`: the address of a server an Administrator added (#2607), as this Agent's own profile holds it: two Agents can hold two
 *  servers under one name, and the page shows each. */
export type AppAgent={id:string,name:string,connection:string,main:boolean,own:boolean,state:AppState|null,reason?:string,keys?:string[],files?:string[],url?:string};
/** A field an app asks for, as the page draws it, never a stored value. */
export type AppEnv={name:string,prompt:string,required:boolean};
/** `state` is mergedState(agents), never stored. `clientNeeded`: the vendor refuses dynamic registration and the install
 *  has no client of its own yet (#914), so nothing can be connected until its Owner adds one; `guide` says how. */
/** `wayBack`: the address to name at the vendor, for an App that signs in with a client the Company makes there. */
export type CompanyApp={key:string,wayBack?:string,name:string,mark:string,category:AppCategory,source:AppSource,url?:string,command?:string,args?:string[],keys?:string[],files?:string[],docs?:string,auth?:AppAuth,care?:'customers'|'money',fields?:AppEnv[],preset?:AppPreset,clientNeeded?:{guide:string},state:AppState,agents:AppAgent[]};
// An App's tool as the Engine names it (`mcp__<server>__<tool>`): its App's name and its own, null for a tool of no App.
export const appToolOf:(name:unknown)=>{app:string,tool:string}|null;
export const appKey:RegExp;
export const apps:readonly App[];
export const appByKey:(key:unknown)=>App|undefined;
export const offeredApp:(key:unknown)=>App|undefined;
export const openDesignGuide:string;
export const odooGuide:string;
export const googleAnalyticsGuide:string;
export const metaPageGuide:string;
export const customApp:(key:string,kind?:{command?:boolean})=>App;
export const presetOf:(key:unknown)=>App|undefined;
export const appSearchWords:(app:{name:string,style:string,category:string},catalogues:Record<string,string>[])=>string;
export const serverKeyOf:(name:unknown)=>string;
export const tokenKeyName:(key:string)=>string;
export const tokenNameFits:(key:string)=>boolean;
export function knownApp(name:string):{key:string,name:string,mark:string}|undefined;
export function appState(installed:boolean,tested:'connected'|'waiting'|'attention'|'refused'|'failed'|'unreachable'):AppState;
export function appsTally(items:readonly {state:AppState}[]):{connected:number,waiting:number,attention:number,checking:number};
export function appsGroups<T extends {state:AppState}>(items:readonly T[]):{connected:T[],waiting:T[],off:T[]};
export function mergedState(agents:readonly {own:boolean,state:AppState|null}[]):AppState;
export function oauthConfig(redirectUri:string|null,client?:OAuthClient|null):{oauth?:{redirect_uri:string,client_id?:string,client_secret?:string}};
export function appConfig(app:{readonly key:string,readonly auth?:string},redirectUri:string|null,client?:OAuthClient|null):{mcp_servers:Record<string,{enabled:true,oauth?:{redirect_uri:string,client_id?:string,client_secret?:string}}>};
