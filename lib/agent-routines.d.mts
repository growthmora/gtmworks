import type { Routine, RoutineLastResult } from './engine.mjs';
export type AgentRoutines = { agent: string, name: string, connection: string, main: boolean, state: 'found', routines: Routine[] }
 | { agent: string, name: string, connection: string, main: boolean, state: 'refused' | 'unreachable' | 'failed', routines: null };
export type CompanyRoutines = { state: 'found', agents: AgentRoutines[] } | { state: 'invalid' | 'failed' | 'noEngine', agents: null };
export type OneAgentRoutines = { state: 'found', routines: Routine[] } | { state: 'invalid' | 'failed' | 'missing' | 'noEngine' | 'refused' | 'unreachable', routines: null };
export type RoutineAction = 'create' | 'change' | 'pause' | 'resume' | 'run' | 'delete' | 'deliver' | 'edit' | 'model' | 'skills';
export type RoutineChangeState = { state: 'done', routine: Routine | null, logged: boolean }
 | { state: 'notKept', routine: Routine }
 | { state: 'missing' | 'invalid' | 'notAllowed' | 'noEngine' | 'busy' | 'refused' | 'unreachable' | 'failed' | 'modelNotOffered' | 'skillUnknown' };
export function readCompanyRoutines(db: unknown, request: { company: string }): Promise<CompanyRoutines>;
export function changeAgentRoutine(db: unknown, request: { company: string, agent: unknown, action: unknown, routine?: unknown, name?: unknown, prompt?: unknown, schedule?: unknown, timezone?: unknown, toTeamChat?: unknown, model?: unknown, skills?: unknown, openTeamChat?: () => Promise<string>, access?: unknown }): Promise<RoutineChangeState>;
export function readAgentRoutines(db: unknown, request: { company: string, agent: unknown }): Promise<OneAgentRoutines>;
export function readRoutineLastResult(db: unknown, request: { company: string, agent: unknown, routine: unknown }): Promise<RoutineLastResult | { state: 'invalid' | 'noEngine' }>;
// What a Routine may be given (#1258): the models the Company's Providers offer the Agent's profile, the Agent's own
// model, and the Agent's Skills.
export type RoutineChoices = { state: 'found', agentModel: { provider: string, model: string } | null, models: { provider: string, providerName: string, model: string }[], skills: { name: string, description: string }[] }
 | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' };
export function readRoutineChoices(db: unknown, request: { company: string, agent: unknown, access?: unknown }): Promise<RoutineChoices>;
