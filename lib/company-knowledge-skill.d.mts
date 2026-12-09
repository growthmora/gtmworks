import type { KnowledgePart } from './company-knowledge.mjs';
export type KnowledgeOutcome = 'companyKnowledgeSaved' | 'companyKnowledgeCleared' | 'companyKnowledgeSavedOpenKept' | 'companyKnowledgeClearedOpenKept' | 'companyKnowledgeUnchanged' | 'companyKnowledgeChanged' | 'companyKnowledgeNotAllowed' | 'companyKnowledgeInvalid' | 'companyKnowledgeTooLong' | 'companyKnowledgeTooLongTogether' | 'companyKnowledgeSecret' | 'companyKnowledgeFailed';
export function knowledgeSkill(parts: Partial<Record<KnowledgePart, string>>): string;
export function readKnowledge(db: unknown, company: string): Promise<{ state: string, parts: Partial<Record<KnowledgePart, string>> | null }>;
export function saveKnowledge(db: unknown, edit: { company: string, part: unknown, opened: unknown, body: unknown }): Promise<KnowledgeOutcome>;
