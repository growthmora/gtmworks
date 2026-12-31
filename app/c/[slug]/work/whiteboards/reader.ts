import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';

/** Who reads a screen of the whiteboards (#5050), and whether Work has its Plan tab, or how the read ends for one who may
 * not: `path` is where a sign-in returns to. */
export async function whiteboardsReader(slug: string, path: string) {
 const db = await supabase(); const reader = await companyReader(slug);
 if (!reader) return { kind: 'go', to: `/sign-in?next=${encodeURIComponent(`/c/${slug}/${path}`)}` } as const;
 if (reader.removed) return { kind: 'go', to: removedHref(reader.removed) } as const;
 const { company, role } = reader; if (!company || !role) return { kind: 'missing' } as const;
 const plan = planBoardRuns() && await db.rpc('addons_on', { c: company.id }).then(({ data }) => Array.isArray(data) && data.includes('plan-board'), () => false);
 return { kind: 'reader', db, company, role, plan, person: reader.user.id } as const;
}
