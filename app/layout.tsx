import './globals.css';
import './tokens.css';
import './reduce-motion.css';
import './print.css';
import { NavigationFeedback } from '@/lib/link';
import { FailureNotice } from '@/lib/failure-notice';
import { ClientErrorReporter } from '@/lib/client-errors';
import { InstallUse } from '@/lib/install-use';
import { KeyboardOpen } from '@/lib/phone-keyboard';
import { ToastHost } from './toast';
import { TabTitle } from './unread-count';
import { CopiedLook } from './copied-look';
import { earlyEnterScript } from '@/lib/early-enter';
import { earlyErrorsScript } from '@/lib/early-errors';
import { earlyFrameScript } from '@/lib/early-frame';
import { cookies, headers } from 'next/headers';
import { Wired } from '@/lib/wired';
import { ServerNow } from '@/lib/hydrated';
import type { Viewport } from 'next';
import { connection } from 'next/server';
import { phoneViewport } from '@/lib/phone-viewport.mjs';
export const metadata = { title: 'gtmworks' };
// The manifest's theme colour, where Next reads it (#453).
export async function generateViewport(): Promise<Viewport> { return { themeColor: '#1C1C1C', ...phoneViewport((await headers()).get('user-agent')) }; }
// The early Enter's script (lib/early-enter, #1417) is first in the body, so it is there before any Message box is drawn.
// The page says it is wired once its first draw committed (lib/wired.tsx, #3226): `data-wired` is `false` as drawn, and
// `Wired`, last, sets it, so its effect runs after the others of that draw. React keeps the attribute it drew and never
// writes it again, as it does not change.
// Every page is drawn for its request, as it was while the layout read the person's language and theme (#3700): a page
// that reads the database through the service key alone, as /first-run does, is never drawn once at build time.
// The person's density on this browser (#3701, Settings › Your account, app/settings-account-parts.tsx): compact or comfortable, as
// they chose it; with no choice a computer is compact. A phone is always comfortable (app/shell/frame.css).
const densities=new Set(['compact','comfortable']);
// The person's Reduce motion (#3704, Settings › Your account): `<html data-reduce-motion>` while they chose it, from the cookie that
// mirrors their own row (app/reduce-motion-mark.tsx), so a page is drawn calm from its first paint.
export default async function Layout({children}:{children:React.ReactNode}) { await connection(); const jar=await cookies(), density=jar.get('gw-density')?.value; return <html lang="en" dir="ltr" data-wired="false" data-density={density&&densities.has(density)?density:undefined} data-reduce-motion={jar.get('gw-reduce-motion')?.value==='on'?'on':undefined}><head><script dangerouslySetInnerHTML={{__html:earlyFrameScript}}/></head><body><script dangerouslySetInnerHTML={{__html:earlyErrorsScript}}/><script dangerouslySetInnerHTML={{__html:earlyEnterScript}}/><NavigationFeedback /><FailureNotice /><ClientErrorReporter /><InstallUse /><KeyboardOpen /><CopiedLook /><ToastHost /><TabTitle /><ServerNow at={new Date().getTime()}>{children}</ServerNow><Wired /></body></html>; }
