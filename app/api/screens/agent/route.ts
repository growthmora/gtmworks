import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { agentScreen } from '@/app/c/[slug]/agents/[[...rest]]/screen-read';

// An Agent's page's read (#5787), asked with the values of the page's address: `slug`, `agent`, `tab` when it names one, and
// `view` when it has one.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>agentScreen({slug:givenOnce(asked,'slug')??'',
 parts:[givenOnce(asked,'agent')??'',...asked.getAll('tab')],view:givenOnce(asked,'view')}));
