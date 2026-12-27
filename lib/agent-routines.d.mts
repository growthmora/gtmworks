import type { Routine, RoutineBlueprint, RoutineLastResult } from './engine.mjs';
export type AgentRoutines = { agent: string, name: string, connection: string, main: boolean, state: 'found', routines: Routine[] }
 | { agent: string, name: string, connection: string, main: boolean, state: 'refused' | 'unreachable' | 'failed', routines: null };
export type CompanyRoutines = { state: 'found', agents: AgentRoutines[] } | { state: 'invalid' | 'failed' | 'noEngine', agents: null };
export type OneAgentRoutines = { state: 'found', routines: Routine[] } | { state: 'invalid' | 'failed' | 'missing' | 'noEngine' | 'refused' | 'unreachable', routines: null };
export type RoutineAction = 'create' | 'change' | 'pause' | 'resume' | 'run' | 'delete' | 'deliver' | 'edit' | 'model' | 'skills' | 'options' | 'look' | 'blueprint';
export type RoutineChangeState = { state: 'done', routine: Routine | null, logged: boolean, zoneUnset?: true }
 | { state: 'notKept' | 'textChanged', routine: Routine }
 | { state: 'refused', reason?: string }
 | { state: 'missing' | 'invalid' | 'notAllowed' | 'noEngine' | 'busy' | 'refused' | 'unreachable' | 'failed' | 'modelNotOffered' | 'skillUnknown' | 'toolsetUnknown' | 'targetUnknown' | 'zoneUnknown' | 'noApp' | 'ownScript' | 'watchesPage' | 'startsAfter' | 'startsAfterDaily' | 'badValue' | 'unread' };
export function readCompanyRoutines(db: unknown, request: { company: string }): Promise<CompanyRoutines>;
export type CompanyRoutineWeek = { state: 'found', agents: import('./numbers.mjs').RoutineWeek[], partial: boolean, older?: boolean } | { state: 'invalid' | 'failed' | 'noEngine', agents: null };
export function readCompanyRoutineWeek(db: unknown, request: { company: string, since: number }): Promise<CompanyRoutineWeek>;
export function changeAgentRoutine(db: unknown, request: { company: string, agent: unknown, action: unknown, routine?: unknown, name?: unknown, prompt?: unknown, was?: unknown, schedule?: unknown, timezone?: unknown, toTeamChat?: unknown, model?: unknown, skills?: unknown, options?: unknown, look?: unknown, blueprint?: unknown, values?: unknown, openTeamChat?: () => Promise<string>, access?: unknown }): Promise<RoutineChangeState>;
export function readAgentRoutines(db: unknown, request: { company: string, agent: unknown }): Promise<OneAgentRoutines>;
export function readRoutineLastResult(db: unknown, request: { company: string, agent: unknown, routine: unknown }): Promise<RoutineLastResult | { state: 'invalid' | 'noEngine' }>;
export function readRoutineRuns(db: unknown, request: { company: string, agent: unknown, routine: unknown, before?: number | null }): Promise<import('./engine.mjs').RoutineRunsRead | { state: 'invalid' | 'noEngine', runs: null, next: null }>;
// One run of one of an Agent's Routines (#1825), by its session: what it was asked, its steps as a reply draws them, and
// the text it ended with. A session that is no run of the Agent's own job, or an Agent the reader is not shown, is missing.
export type RoutineRun = {
 agent: string, agentName: string, routine: string, routineName: string, routineTimezone?: string | null,
 outcome: 'text' | 'silent' | 'empty' | 'failed' | 'running', prompt: string | null,
 steps: { list: { tool: string, preview: string | null, state: 'started' | 'done' | 'failed', label?: string, error?: string }[], seconds: number | null } | null,
 // Its words without the files they hand over, those files, and the names of the ones it could not hand over.
 text: string | null, files?: import('./conversations').MessageFile[], missed?: string[],
};
export type RoutineRunRead = { state: 'found', run: RoutineRun } | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' | 'older' };
export function readRoutineRun(db: unknown, request: { company: string, agent: unknown, session: unknown, routine: unknown }): Promise<RoutineRunRead>;
export function readRoutineRunFile(db: unknown, request: { company: string, agent: unknown, session: unknown, routine: unknown, file: string, look?: boolean }): ReturnType<typeof import('./reply-files.mjs').readReplyFile>;
// What a Routine may be given (#1258): the models the Company's Providers offer the Agent's profile, the Agent's own
// model, and the Agent's Skills; and how it may run (#3707): the toolsets the Agent has on, the channels connected to the
// Engine, and the Agent's Routines another may follow, each null when it could not be read.
export type RoutineChoices = { state: 'found', agentModel: { provider: string, model: string } | null, models: { provider: string, providerName: string, model: string }[], skills: { name: string, description: string }[],
  toolsets: { name: string, label: string }[] | null, targets: { id: string, name: string, ready: boolean }[] | null, routines: { id: string, name: string }[] | null }
 | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' };
export function readRoutineChoices(db: unknown, request: { company: string, agent: unknown, access?: unknown }): Promise<RoutineChoices>;
// The Engine's blueprints an Agent's Routine may be made from (#3707).
export function readRoutineBlueprints(db: unknown, request: { company: string, agent: unknown }): Promise<{ state: 'found', blueprints: RoutineBlueprint[] } | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' | 'refused' | 'unreachable' }>;
// What a Routine may look at before it runs (#4204): an App's kinds of record, or with `kind` the fields of one a filter may use.
export function readRoutineLooks(db: unknown, request: { company: string, agent: unknown, source: unknown, kind?: unknown }): Promise<import('./engine.mjs').LookKinds | import('./engine.mjs').LookFields | { state: 'invalid' | 'missing' | 'failed' | 'noEngine' }>;
