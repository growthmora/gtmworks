import type { NextRequest } from 'next/server';
import { cappedBody } from '@/lib/request-body.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { caller, refused, reply } from '@/lib/whiteboards/caller';
import { largestImage } from '@/lib/whiteboards/image-rules.mjs';
import { copyImages, putImage } from '@/lib/whiteboards/images.mjs';

// An image put on a whiteboard (#5052, ADR 0092): its bytes, or, as JSON, the images of another board it is pasted from.
const file = 'app/api/whiteboards/[board]/images/route.ts';
export async function POST(request: NextRequest, { params }: { params: Promise<{ board: string }> }) {
 try {
  const { board } = await params; if (!isUuid(board)) return reply({ error: 'whiteboardNotFound' }, 404);
  const asked = await caller(request, request.nextUrl.searchParams.get('company'), (db, company, person) => routePermission(db, file, 'POST', company, person));
  if ('refused' in asked) return asked.refused;
  if (request.headers.get('content-type')?.startsWith('application/json')) {
   const { from, images } = (await request.json().catch(() => null) ?? {}) as { from?: unknown, images?: unknown };
   const came = await copyImages(asked.db, { board, from, images }); return 'error' in came ? refused(came.error) : reply(came);
  }
  const bytes = await cappedBody(request, largestImage); if (!bytes) return reply({ error: 'whiteboardImageLarge' }, 413);
  const put = await putImage(asked.db, { board, bytes }); return 'error' in put ? refused(put.error) : reply(put, 201);
 } catch (error) { return refused(error); }
}
