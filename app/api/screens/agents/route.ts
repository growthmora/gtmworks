import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { agentsScreen } from '@/app/c/[slug]/agents/[[...rest]]/screen-read';

// The Agents' read (#5787), asked with the page's address: `slug`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>agentsScreen({slug:givenOnce(asked,'slug')??''}));
