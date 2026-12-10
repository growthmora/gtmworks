export function assistantMarkName(name: unknown): string;
export function outsideAssistantMark(name: unknown): string;
export function outsideAssistantOf(text: unknown): { assistant: string; text: string } | null;
export function assistantMarkWords(text: string): boolean;
export const assistantMarkRefusal: string;
export function teamChatHead(person: unknown, assistant?: unknown): string;
export function teamChatHeadOf(head: string): { person: string; assistant: string | null };
export const teamChatHeadLimit: number;
