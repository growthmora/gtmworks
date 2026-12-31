import { supabase } from '@/lib/supabase';
import { screenReader } from '@/lib/screen-reader';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';

/** Who reads a screen of the whiteboards (#5050), and whether Work has its Plan tab, or how the read ends for one who may
 * not: `path` is where a sign-in returns to. */
export async function whiteboardsReader(slug: string, path: string) {
 const db = await supabase(); const { reader, ends } = await screenReader(slug, `/c/${slug}/${path}`);
 if (ends) return ends;
 const { company, role } = reader; if (!role) return { kind: 'missing' } as const;
 const plan = planBoardRuns() && await db.rpc('addons_on', { c: company.id }).then(({ data }) => Array.isArray(data) && data.includes('plan-board'), () => false);
 return { kind: 'reader', db, company, role, plan, person: reader.user.id } as const;
}
