import { NextRequest, NextResponse } from 'next/server';
import { protectedResourceMetadata, publicOrigin } from '@/lib/outside-assistant.mjs';

// RFC 9728's protected resource metadata (#2134, ADR 0051): a client given only the /mcp address reads this at the
// well-known path, learns which authorization server signs people in, and finds its way to gtmworks's consent page.
// Both the root path and the /mcp suffix a path-aware client asks for are answered here.
export function GET(request: NextRequest) {
 return NextResponse.json(protectedResourceMetadata(publicOrigin(request)), { headers: { 'Cache-Control': 'public, max-age=600' } });
}
