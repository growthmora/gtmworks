export const linkSecretShape: RegExp;
export function generateLinkSecret(): string;
export function attemptSecret(attempt: unknown, details: unknown[], key?: string): string;
export function linkAlreadyMade(error: { code?: string, message?: string } | null): boolean;
export function linkSecretHash(secret: string): string;
export function inviteLink(origin: string, secret: string): string;
export function passwordLink(origin: string, secret: string): string;
