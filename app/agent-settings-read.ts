// One Agent's listed settings as GET /api/agent-settings answers them, for the parts of its page that draw them. The route
// answers 200 with null settings while the Engine does not answer: that is no answer here, so `usePart` asks again (#5356).
export type AgentSetting={key:string,value:unknown,choices?:unknown};
type AgentSettingsRead={own:boolean,settings:AgentSetting[],readAt:number};
export function agentSettingsOf(body:unknown):AgentSettingsRead|null {
 const read=body as {agents?:{own?:unknown,settings?:unknown}[]|null,readAt?:unknown}|null;
 const agent=read?.agents?.[0]; if(!Array.isArray(agent?.settings)) return null;
 return {own:agent.own===true,settings:agent.settings as AgentSetting[],readAt:typeof read?.readAt==='number'?read.readAt:Date.now()};
}
