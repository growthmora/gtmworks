import type { NextRequest } from 'next/server';
import { screenAnswer } from '@/lib/screen-answer';
import { givenOnce } from '@/lib/screen-read';
import { askedOf, sectionScreen } from '@/app/c/[slug]/[[...section]]/section-read';

// Where a Company's address leads (#5790): `slug`, `path` for what stands after it (none is Chats), and the address's own values.
export const GET=({nextUrl:{searchParams:asked}}:NextRequest)=>screenAnswer(()=>sectionScreen({slug:givenOnce(asked,'slug')??'',section:givenOnce(asked,'path')||'chats',asked:askedOf(asked)}));
