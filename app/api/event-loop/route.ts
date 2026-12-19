import { NextRequest, NextResponse } from 'next/server';
import { ownerKeyHeader } from '@/lib/open-turns-read.mjs';
import { eventLoopAnswer } from '@/lib/event-loop-read.mjs';

// How long this web process's event loop kept requests waiting since the last read (#3755, lib/event-loop-read.mjs): the
// pair handoff proof reads it from A every second. Only this install's key reads it, so no browser does.
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
 const { status, body } = await eventLoopAnswer(request.headers.get(ownerKeyHeader));
 return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
