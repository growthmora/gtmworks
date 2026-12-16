export type BusinessLine = { slug: string, name: string, description: string, instance?: string };
export type BusinessLines = { state: 'found' | 'none', lines: BusinessLine[] } | { state: string, lines: null };
export function readBusinessLines(db: unknown, company: string): Promise<BusinessLines>;
export function readBusinessLinesOn(engine: { profile?: string | null, on: (profile: string) => unknown }, company: string): Promise<BusinessLines>;
export function makeBusinessLine(db: unknown, line: { company: string, name: unknown, description: unknown }): Promise<{ outcome: string, slug?: string }>;
export function editBusinessLine(db: unknown, edit: { company: string, slug: unknown, opened: unknown, name: unknown, description: unknown }): Promise<{ outcome: string, slug?: string, line?: BusinessLine }>;
export function countBusinessLineCards(db: unknown, line: { company: string, slug: unknown }): Promise<{ outcome: string, open?: number, archived?: number }>;
export function removeBusinessLine(db: unknown, line: { company: string, slug: unknown, instance?: unknown }): Promise<{ outcome: string, slug?: string, open?: number, archived?: number }>;
