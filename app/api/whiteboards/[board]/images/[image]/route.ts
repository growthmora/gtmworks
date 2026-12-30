import { NextResponse, type NextRequest } from 'next/server';
import { imageType } from '@/addons/plan-board/contract.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { readImage } from '@/lib/whiteboards/images.mjs';

// One image of a whiteboard (#5052, ADR 0092), for a person who may read the board. An image never changes, so their own
// browser may keep it a few minutes; nobody else's does.
const file = 'app/api/whiteboards/[board]/images/[image]/route.ts';
export async function GET(request: NextRequest, { params }: { params: Promise<{ board: string, image: string }> }) {
 try {
  const { board, image } = await params; const none = () => reply({ error: 'whiteboardNotFound' }, 404); if (!isUuid(board) || !isUuid(image)) return none();
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'GET', company, person));
  if ('refused' in asked) return asked.refused;
  const read = await readImage(asked.db, { board, image }); if (!read) return none(); if ('error' in read) return refused(read.error);
  const bytes = Buffer.from(await read.file.arrayBuffer()); const type = imageType(bytes); if (!type) return none();
  return new NextResponse(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
 } catch (error) { return refused(error); }
}
