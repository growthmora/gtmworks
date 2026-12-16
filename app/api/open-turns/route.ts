import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/uuid.mjs';
import { openTurnsAnswer, ownerKeyHeader } from '@/lib/open-turns-read.mjs';

// A page process's read of the Turns the owner holds open now (#3532, lib/open-turns-read.mjs): the gateway keeps every
// `/api/` route on the owner, and only this install's web processes hold the key it asks, so no browser reads it.
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
 const company = request.nextUrl.searchParams.get('company');
 const { status, body } = await openTurnsAnswer({ key: request.headers.get(ownerKeyHeader), company: isUuid(company) ? company : null });
 return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
