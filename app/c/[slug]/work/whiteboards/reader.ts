import { notFound, redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { companyReader, removedHref } from '@/lib/company-reader';
import { planBoardRuns } from '@/lib/plan-board-gate.mjs';

/** Who opens a page of the whiteboards (#5050), and whether Work has its Plan tab: `path` is where a sign-in returns to. */
export async function whiteboardsReader(slug: string, path: string) {
 const db = await supabase(); const reader = await companyReader(slug);
 if (!reader) redirect(`/sign-in?next=${encodeURIComponent(`/c/${slug}/${path}`)}`);
 if (reader.removed) redirect(removedHref(reader.removed));
 const { company, role } = reader; if (!company || !role) notFound();
 const plan = planBoardRuns() && await db.rpc('addons_on', { c: company.id }).then(({ data }) => Array.isArray(data) && data.includes('plan-board'), () => false);
 return { db, company, role, plan, person: reader.user.id };
}
