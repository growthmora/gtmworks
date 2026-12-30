export type ScheduleForm = { kind: 'daily', h: number, m: number } | { kind: 'weekly', dow: number, h: number, m: number } | { kind: 'monthly', h: number, m: number } | { kind: 'hourly' } | { kind: 'once', date: string, h: number, m: number };
type T = (key: string, ...values: unknown[]) => string;
export function cronOf(form: unknown): string | null;
export function formOf(expr: unknown): ScheduleForm | null;
export function onceFormOf(iso: unknown): ScheduleForm | null;
export function scheduleLabel(t: T, schedule: { kind?: string, expr: string | null, display: string | null }): string;
export function whenOf(t: T, locale: string, iso: string, zone: string | null, now?: Date): string;
export function fullTimeOf(locale: string, iso: string | null | undefined, zone: string | null): string;
export function dailyClock(t: T, schedule: { expr: string | null }): string | null;
