import { signedInUser } from '@/lib/supabase';

// Whether this request carries a session the auth service accepts, and nothing else about it: the sign-in page asks
// before it opens the next page (lib/session-reaches-server.mjs, #2438).
export const dynamic = 'force-dynamic';
export async function GET() {
  const { data: { user } } = await signedInUser();
  return Response.json({ signedIn: !!user }, { headers: { 'Cache-Control': 'no-store' } });
}
