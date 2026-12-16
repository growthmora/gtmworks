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
export type CompanyRoutineWeek = { state: 'found', agents: import('./numbers.mjs').RoutineWeek[], partial: boolean } | { state: 'invalid' | 'failed' | 'noEngine', agents: null };
export function readCompanyRoutineWeek(db: unknown, request: { company: string, since: number }): Promise<CompanyRoutineWeek>;
export function changeAgentRoutine(db: unknown, request: { company: string, agent: unknown, action: unknown, routine?: unknown, name?: unknown, prompt?: unknown, schedule?: unknown, timezone?: unknown, toTeamChat?: unknown, model?: unknown, skills?: unknown, openTeamChat?: () => Promise<string>, access?: unknown }): Promise<RoutineChangeState>;
export function readAgentRoutines(db: unknown, request: { company: string, agent: unknown }): Promise<OneAgentRoutines>;
export function readRoutineLastResult(db: unknown, request: { company: string, agent: unknown, routine: unknown }): Promise<RoutineLastResult | { state: 'invalid' | 'noEngine' }>;
// One run of one of an Agent's Routines (#1825), by its session: what it was asked, its steps as a reply draws them, and
// the text it ended with. A session that is no run of the Agent's own job, or an Agent the reader is not shown, is missing.
export type RoutineRun = {
 agent: string, agentName: string, routine: string, routineName: string,
 outcome: 'text' | 'silent' | 'empty' | 'failed' | 'running', prompt: string | null,
 steps: { list: { tool: string, preview: string | null, state: 'started' | 'done' | 'failed', label?: string, error?: string }[], seconds: number | null } | null,
 text: string | null,
};
export type RoutineRunRead = { state: 'found', run: RoutineRun } | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' };
export function readRoutineRun(db: unknown, request: { company: string, agent: unknown, session: unknown, routine: unknown }): Promise<RoutineRunRead>;
// What a Routine may be given (#1258): the models the Company's Providers offer the Agent's profile, the Agent's own
// model, and the Agent's Skills.
export type RoutineChoices = { state: 'found', agentModel: { provider: string, model: string } | null, models: { provider: string, providerName: string, model: string }[], skills: { name: string, description: string }[] }
 | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' };
export function readRoutineChoices(db: unknown, request: { company: string, agent: unknown, access?: unknown }): Promise<RoutineChoices>;
