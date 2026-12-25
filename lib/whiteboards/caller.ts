import { NextResponse, type NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { refusal } from './server.mjs';

// What the whiteboards' routes share (#5050): their answers, never kept by a browser, and who asks. Each route asks its
// own row of lib/route-permissions.mjs with `may`; the database's functions say the rest.
export const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
/** A refusal of the database's in its own word, a fault logged and said plainly. */
export function refused(error: unknown) {
 const known = refusal(error);
 if (known) return reply({ error: known.reason }, known.status);
 logActionFailure('whiteboards', error); return reply({ error: 'whiteboardFailed' }, 500);
}
type Db = Awaited<ReturnType<typeof supabase>>;
export async function caller(request: NextRequest, company: unknown, may: (db: Db, company: string, person: string) => Promise<string>) {
 const db = await supabase();
 const { data: { user } } = await db.auth.getUser();
 if (!user) return { refused: reply({ error: 'signedOut' }, 401) } as const;
 if (request.method !== 'GET' && crossSiteWrite(request.headers)) return { refused: reply({ error: 'whiteboardReadOnly' }, 403) } as const;
 if (!isUuid(company)) return { refused: reply({ error: 'whiteboardInvalid' }, 400) } as const;
 const allowed = await may(db, company, user.id);
 if (allowed !== 'allowed') return { refused: allowed === 'failed' ? reply({ error: 'whiteboardFailed' }, 503) : reply({ error: 'whiteboardReadOnly' }, 403) } as const;
 return { db, company, person: user.id } as const;
}
