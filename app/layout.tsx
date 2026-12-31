import './globals.css';
import './tokens.css';
import './reduce-motion.css';
import './print.css';
import { WindowParts } from './window-parts';
import { earlyEnterScript } from '@/lib/early-enter';
import { earlyErrorsScript } from '@/lib/early-errors';
import { earlyFrameScript } from '@/lib/early-frame';
import { cookies, headers } from 'next/headers';
import type { Viewport } from 'next';
import { connection } from 'next/server';
import { phoneViewport } from '@/lib/phone-viewport.mjs';
import { documentMarks, themeColor } from '@/lib/document-marks.mjs';
export const metadata = { title: 'gtmworks' };
export async function generateViewport(): Promise<Viewport> { return { themeColor, ...phoneViewport((await headers()).get('user-agent')) }; }
// The early Enter's script (lib/early-enter, #1417) is first in the body, so it is there before any Message box is drawn.
// The page says it is wired once its first draw committed (lib/wired.tsx, #3226): `data-wired` is `false` as drawn, and
// `Wired`, last, sets it, so its effect runs after the others of that draw. React keeps the attribute it drew and never
// writes it again, as it does not change.
// Every page is drawn for its request, as it was while the layout read the person's language and theme (#3700): a page
// that reads the database through the service key alone, as /first-run does, is never drawn once at build time.
export default async function Layout({children}:{children:React.ReactNode}) { await connection(); const jar=await cookies(); return <html lang="en" dir="ltr" data-wired="false" {...documentMarks(name=>jar.get(name)?.value)}><head><script dangerouslySetInnerHTML={{__html:earlyFrameScript}}/></head><body><script dangerouslySetInnerHTML={{__html:earlyErrorsScript}}/><script dangerouslySetInnerHTML={{__html:earlyEnterScript}}/><WindowParts at={new Date().getTime()}>{children}</WindowParts></body></html>; }
