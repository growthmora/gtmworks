import { isUuid } from '@/lib/uuid.mjs';
import { mustRead } from '@/lib/read-failed';
import type { ScreenRead } from '@/lib/screen-read';
import type { Answer } from '@/lib/whiteboards/doc.mjs';
import { readBoard, refusal } from '@/lib/whiteboards/server.mjs';
import { whiteboardsReader } from '../reader';

export type WhiteboardScreen = {
 company: string,
 /** Whether Work has its Plan tab. */
 plan: boolean,
 first: Answer,
};

/** All that one whiteboard is drawn from (#5789), with the values of its address. A board
 * the person may not read, one of another Company and one that does not exist are all "not found". */
export async function whiteboardScreen({ slug, board }: { slug: string, board: string }): Promise<ScreenRead<WhiteboardScreen>> {
 const reader = await whiteboardsReader(slug, `work/whiteboards/${board}`);
 if (reader.kind !== 'reader') return reader;
 const { db, company, plan, person } = reader; const missing = { kind: 'missing' } as const;
 if (!isUuid(board)) return missing;
 const read = await readBoard(db, board.toLowerCase());
 // Any other error throws, and is a read that failed.
 if ('error' in read) return refusal(read.error)?.status === 404 ? missing : mustRead({ data: missing, error: read.error }, 'whiteboard');
 if (read.answer.board.company !== company.id) return missing;
 return { kind: 'screen', person, data: { company: company.id, plan, first: read.answer } };
}
