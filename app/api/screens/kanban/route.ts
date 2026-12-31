import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { boardScreen } from '@/app/c/[slug]/[[...section]]/board-screen-read';

// The Kanban board's read (#5788), asked with the values of the page's address: `slug`, `card` and `board` when it has them,
// and `path` for an old address of the board (`work/board`, `work/board/<number>`, `projects`), which is sent on.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>boardScreen({slug:givenOnce(asked,'slug')??'',path:givenOnce(asked,'path')??'work/kanban',card:givenOnce(asked,'card'),board:givenOnce(asked,'board')}));
