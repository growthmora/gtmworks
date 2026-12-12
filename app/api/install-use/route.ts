import { NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A page followed inside the app (#2889, ADR 0020): Next's client navigation asks for the page with headers the
// middleware never sees, so the page itself says it moved (lib/install-use.tsx) and this marks the install used, as the
// middleware does for a page opened and for every request that writes. It answers the same to anyone, so a signed-out
// page logs nothing: only a signed-in member moves the time (note_install_use), and the time is all it keeps.
const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
export async function POST(request: NextRequest) {
 if (crossSiteWrite(request.headers)) return done();
 const db = await supabase();
 const { data: { user } } = await db.auth.getUser();
 if (user) await db.rpc('note_install_use').then(() => undefined, () => undefined);
 return done();
}
