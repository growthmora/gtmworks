import { repositoryUrl } from '@/lib/repository.mjs';

// gtmworks's own place to ask for help (#2582): the Plan board's Help page links Contact support here, so the Add-on, which
// ships without lib/, never writes the repository's address. The project's tracker is where its help is asked for
// (CONTRIBUTING.md); the address comes from lib/repository.json alone.
export function GET() {
 return new Response(null, { status: 307, headers: { Location: `${repositoryUrl}/issues/new`, 'Cache-Control': 'no-store' } });
}
