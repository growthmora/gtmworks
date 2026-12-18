import { signedInUser } from '@/lib/supabase';

// Whether this request carries a live session, and nothing else about it: the sign-in page asks before it opens the
// next page (lib/session-reaches-server.mjs, #2438). Live as a page reads it (lib/supabase signedInUser, ADR 0069).
export const dynamic = 'force-dynamic';
export async function GET() {
  const { data: { user } } = await signedInUser();
  return Response.json({ signedIn: !!user }, { headers: { 'Cache-Control': 'no-store' } });
}
