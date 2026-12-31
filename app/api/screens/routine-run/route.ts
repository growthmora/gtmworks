import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { routineRunScreen } from '@/app/c/[slug]/routines/[agent]/runs/[session]/screen-read';

// A Routine's run's read (#5790), asked with the values of the page's address: `slug`, `agent`, `session` and `routine`.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>routineRunScreen({slug:givenOnce(asked,'slug')??'',agent:givenOnce(asked,'agent')??'',session:givenOnce(asked,'session')??'',routine:givenOnce(asked,'routine')}));
