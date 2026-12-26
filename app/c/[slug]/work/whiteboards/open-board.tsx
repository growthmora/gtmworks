'use client';
import { useEffect } from 'react';
import { later } from '@/lib/later';
import type { Answer } from '@/lib/whiteboards/doc.mjs';
import { whiteboardOpened } from '@/lib/whiteboards/opened';

// The canvas and its library are asked for by this page alone, and drawn in the browser: a node's place depends on how wide
// its words are there.
const Canvas = later(() => import('./canvas/canvas'), file => file.default);
export function OpenBoard(props: { company: string, slug: string, person: string, first: Answer, back: string | null, node?: string, gone?: () => void }) {
 // On its own page or beside a chat, it is one the person opened lately (#5147, app/work-list.tsx).
 const { person, company, first: { board: { id } } } = props;
 useEffect(() => whiteboardOpened(person, company, id), [person, company, id]);
 return <Canvas {...props} />;
}
