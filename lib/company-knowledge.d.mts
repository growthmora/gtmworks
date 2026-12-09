export const knowledgeLimit: number;
export function knowledgeCharacters(body: string | null | undefined): number;
export type KnowledgePart = 'voice' | 'audience' | 'products' | 'banned' | 'decisions';
export const knowledgeParts: ReadonlyArray<readonly [part: KnowledgePart, title: string, heading: string]>;
export function pickPart(requested: unknown): KnowledgePart;
export type KnowledgeBlock = { kind: 'p', text: string } | { kind: 'ul', items: string[] };
export function knowledgeBlocks(body: string): KnowledgeBlock[];
export type KnowledgeEnter = { from: number, to: number, insert: string };
export function knowledgeEnter(text: string, caret: number): KnowledgeEnter | null;
