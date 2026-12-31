import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { boardScreen } from '@/app/c/[slug]/[[...section]]/board-screen-read';

// New task's read (#5788): the Kanban board's, with its New task open, asked with the values of the page's address.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>boardScreen({slug:givenOnce(asked,'slug')??'',path:'work/new',card:givenOnce(asked,'card'),board:givenOnce(asked,'board')}));
