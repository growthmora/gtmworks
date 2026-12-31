import { installAnswer } from '@/lib/device-contract.mjs';

export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json(installAnswer(), { headers: { 'Cache-Control': 'no-store' } });
}
