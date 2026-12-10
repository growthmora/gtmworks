import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';

// The person's theme (#2353): the Plan board's account menu sends the choice it drew in Trello's Theme sub-menu, and
// gtmworks keeps it, on the person, as its own settings page does (`set_theme`, app/theme-actions.ts). Only the three
// choices gtmworks names are taken. The request runs as the signed-in person, so RLS decides whose theme it is.
const themes = new Set(['light', 'dark', 'device']);
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function PUT(request: NextRequest) {
 try {
  const db = await supabase();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return reply({ error: 'signedOut' }, 401);
  const allowed = await routePermission(db, 'app/api/theme/route.ts', 'PUT', null, user.id);
  if (allowed !== 'allowed') return reply({ error: 'notAllowed' }, allowed === 'failed' ? 503 : 403);
  const body = await request.json().catch(() => null) as { theme?: unknown } | null;
  const theme = body?.theme;
  if (typeof theme !== 'string' || !themes.has(theme)) return reply({ error: 'themeInvalid' }, 400);
  const { error } = await db.rpc('set_theme', { chosen_theme: theme });
  if (error) return reply({ error: 'themeSaveFailed' }, 500);
  revalidatePath('/', 'layout');
  return reply({ theme });
 } catch { return reply({ error: 'themeSaveFailed' }, 500); }
}
