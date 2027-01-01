import type { ReactNode } from 'react';
import { NavigationFeedback } from '@/lib/link';
import { FailureNotice } from '@/lib/failure-notice';
import { ClientErrorReporter } from '@/lib/client-errors';
import { InstallUse } from '@/lib/install-use';
import { KeyboardOpen } from '@/lib/phone-keyboard';
import { Wired } from '@/lib/wired';
import { ServerNow } from '@/lib/hydrated';
import { ToastHost } from './toast';
import { TabTitle } from './unread-count';
import { CopiedLook } from './copied-look';
import { ReachLine } from './reach-line';

/** What stands in the window around every page, whichever door drew it: the root layout's and the Device app's (device/, #5783).
 * `at` is the time the page was drawn; `line`, the
 * page's line on its own state, where the Device app has more to say on it. `Wired` is last, so its effect runs after the others of the first draw. */
export function WindowParts({at,line=<ReachLine/>,children}:{at:number,line?:ReactNode,children:ReactNode}) {
 return <><NavigationFeedback/><FailureNotice/>{line}<ClientErrorReporter/><InstallUse/><KeyboardOpen/><CopiedLook/><ToastHost/><TabTitle/><ServerNow at={at}>{children}</ServerNow><Wired/></>;
}
