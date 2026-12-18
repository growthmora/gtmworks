import './globals.css';
import './tokens.css';
import { IBM_Plex_Sans } from 'next/font/google';
import { NavigationFeedback } from '@/lib/link';
import { FailureNotice } from '@/lib/failure-notice';
import { ClientErrorReporter } from '@/lib/client-errors';
import { InstallUse } from '@/lib/install-use';
import { ToastHost } from './toast';
import { earlyEnterScript } from '@/lib/early-enter';
import { earlyErrorsScript } from '@/lib/early-errors';
import { Wired } from '@/lib/wired';
import type { Viewport } from 'next';
// The approved reference's face for the shell and the Agent Conversation (app/tokens.css: --gw-font): IBM Plex Sans, the
// Latin letters of the face the reference was drawn in. The interface is English only and dark only (ADR 0070).
const plex = IBM_Plex_Sans({subsets:['latin'],weight:['400','600'],display:'swap',variable:'--font-plex'});
export const metadata = { title: 'gtmworks' };
// The manifest's theme colour, where Next reads it (#453).
export const viewport: Viewport = { themeColor: '#1C1C1C' };
// The early Enter's script (lib/early-enter, #1417) is first in the body, so it is there before any Message box is drawn.
// The page says it is wired once its first draw committed (lib/wired.tsx, #3226): `data-wired` is `false` as drawn, and
// `Wired`, last, sets it, so its effect runs after the others of that draw. React keeps the attribute it drew and never
// writes it again, as it does not change.
export default function Layout({children}:{children:React.ReactNode}) { return <html lang="en" dir="ltr" data-wired="false" className={plex.variable}><body><script dangerouslySetInnerHTML={{__html:earlyErrorsScript}}/><script dangerouslySetInnerHTML={{__html:earlyEnterScript}}/><NavigationFeedback /><FailureNotice /><ClientErrorReporter /><InstallUse /><ToastHost />{children}<Wired /></body></html>; }
