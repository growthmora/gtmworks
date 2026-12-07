import type { NextRequest } from 'next/server';
import { planBoardEmailIn } from '@/lib/plan-board-email.mjs';

// A message the install received for the Plan board (#1396): a card emailed into a board or a comment into a card,
// handed over by the install's mail service with the install owner's secret (lib/plan-board-email.mjs,
// docs/plan-board-email.md). No session: the secret is the service's only way in. The addresses it was delivered to
// come in `?to=`.
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  return planBoardEmailIn(request, { to: request.nextUrl.searchParams.get('to') ?? '' });
}
