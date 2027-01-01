import { canCreateCard } from '@/lib/card-permissions.mjs';
import type { ScreenRead } from '@/lib/screen-read';
import { listBoards } from '@/lib/whiteboards/server.mjs';
import type { Listed } from './boards';
import { whiteboardsReader } from './reader';

export type WhiteboardsScreen = {
 company: string,
 /** Whether Work has its Plan tab. */
 plan: boolean,
 /** Whether the person's Role makes a whiteboard. */
 makes: boolean,
 /** The boards they may see; null when they could not be read, which the list says in its place. */
 first: Listed[] | null,
};

/** All that the list of whiteboards is drawn from (#5789). */
export async function whiteboardsScreen({ slug }: { slug: string }): Promise<ScreenRead<WhiteboardsScreen>> {
 const reader = await whiteboardsReader(slug, 'work/whiteboards');
 if (reader.kind !== 'reader') return reader;
 const { db, company, role, plan, person } = reader;
 const { data, error } = await listBoards(db, company.id);
 return { kind: 'screen', person, data: { company: company.id, plan, makes: canCreateCard({ role }), first: error ? null : data as Listed[] } };
}
