'use client';
import dynamic from 'next/dynamic';
import type { Answer } from '@/lib/whiteboards/doc.mjs';

// The canvas and its library are asked for by this page alone, and drawn in the browser: a node's place depends on how wide
// its words are there.
const Canvas = dynamic(() => import('./canvas/canvas'), { ssr: false });
export function OpenBoard(props: { company: string, slug: string, person: string, first: Answer, back: string | null, gone?: () => void }) { return <Canvas {...props} />; }
