import type { HermesConnection } from './transport.mjs';
export type ProfileTools={state:'configured'|'missing'|'refused'|'unreachable'|'failed'};
export function provideProfile(connection:import('../engine.mjs').EngineConnection,profile:{name:string,soul:string,config:object,noSkills?:boolean,mainAgent?:string|null,shared?:{folder:string,skill:string}|null,displayName?:string|null,effort?:string|null}):Promise<ProfileTools>;
export function readToolsets(connection:HermesConnection):Promise<{state:'found'|'missing'|'refused'|'unreachable'|'failed',toolsets:string[]|null}>;
export function readAgent(connection:import('../engine.mjs').EngineConnection,name:string):Promise<(import('../engine.mjs').FoundAgent)>;
export function listProfiles(connection:import('../engine.mjs').EngineConnection):Promise<{state:'found',names:string[],descriptions:Record<string,string>}|{state:'refused'|'unreachable'}>;
export function writeAgentAbout(connection:HermesConnection,change:{name:string,description:string}):Promise<{state:'written',description:string}|{state:'refused'|'unreachable'|'failed',description:null}>;
