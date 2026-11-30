import type { ScreenPicture } from './engine.mjs';
export type AgentScreen = { state: 'none' | 'asleep' | 'awake', control: 'agent' | 'person', refusal: null | 'missing' | 'busy', busy?: string };
type ScreenRequest = { company: string, agent: unknown, engine?: unknown };
export function readAgentScreen(db: unknown, request: ScreenRequest): Promise<{ state: 'found', screen: AgentScreen } | { state: 'missing' | 'unreachable' }>;
export type AgentScreenWake = { state: 'awake' } | { state: 'notStarted', reason: 'missing' | 'failed' | 'busy', busy?: string } | { state: 'notAllowed' | 'missing' | 'unreachable' | 'failed' };
export function wakeAgentScreen(db: unknown, request: ScreenRequest): Promise<AgentScreenWake>;
export function agentScreenPicture(db: unknown, request: ScreenRequest): Promise<ScreenPicture>;
export function screenLogged(db: unknown, fn: 'log_screen_woken' | 'log_screen_taken' | 'log_screen_given_back', company: string, agent: string): Promise<void>;
